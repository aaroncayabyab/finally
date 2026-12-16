# backend/tests/market/test_massive.py
import asyncio
import logging
from datetime import date

import httpx
import pytest

from app.market import PriceCache, massive_source
from app.market.massive_source import (
    MAX_LOOKBACK_DAYS,
    MassiveDataSource,
    parse_grouped_daily,
    parse_snapshot,
    pick_price,
)

# --- parsing ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("item", "expected"),
    [
        ({"lastTrade": {"p": 192.5}, "min": {"c": 1}, "day": {"c": 2}, "prevDay": {"c": 3}}, 192.5),
        ({"lastTrade": {"p": 0}, "min": {"c": 192.4}, "prevDay": {"c": 3}}, 192.4),
        ({"lastTrade": None, "min": {}, "day": {"c": 192.3}, "prevDay": {"c": 3}}, 192.3),
        ({"day": {"c": 0}, "prevDay": {"c": 191.25}}, 191.25),
        ({}, None),
    ],
)
def test_pick_price_fallback_order(item, expected):
    assert pick_price(item) == expected


def test_parse_snapshot_reference_and_timestamp():
    payload = {
        "status": "OK",
        "tickers": [
            {
                "ticker": "AAPL",
                "lastTrade": {"p": 192.5, "t": 1765900799123456789},
                "prevDay": {"c": 191.25},
            },
            {"ticker": "DEAD", "day": {"c": 0}},  # no usable price: skipped
        ],
    }
    [(ticker, price, reference, ts)] = parse_snapshot(payload)
    assert (ticker, price, reference) == ("AAPL", 192.5, 191.25)
    assert ts.year == 2025 and ts.tzinfo is not None


def test_parse_grouped_daily_handles_empty_days():
    assert parse_grouped_daily({"status": "OK", "resultsCount": 0}) == {}
    assert parse_grouped_daily({"results": [{"T": "AAPL", "c": 192.4}]}) == {"AAPL": 192.4}


# --- helpers ----------------------------------------------------------------


def snapshot_handler(prices: dict[str, float], calls: list | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request)
        assert request.headers["Authorization"] == "Bearer test-key"
        assert "apiKey" not in str(request.url)
        wanted = request.url.params["tickers"].split(",")
        items = [
            {"ticker": t, "lastTrade": {"p": prices[t], "t": 0}, "prevDay": {"c": prices[t] - 1}}
            for t in wanted
            if t in prices
        ]
        return httpx.Response(200, json={"status": "OK", "tickers": items})

    return handler


async def make_source(handler, tickers=(), **kwargs) -> MassiveDataSource:
    """A source whose polls the test drives by calling _poll_once(); the loop is never started."""
    kwargs.setdefault("eod_call_gap", 0)
    source = MassiveDataSource(
        PriceCache(),
        api_key="test-key",
        transport=httpx.MockTransport(handler),
        **kwargs,
    )
    for ticker in tickers:
        await source.add_ticker(ticker)
    return source


# --- snapshot mode ------------------------------------------------------------


async def test_snapshot_poll_writes_cache_and_skips_unknown():
    source = await make_source(snapshot_handler({"AAPL": 192.5}), tickers=["AAPL", "NOPE"])
    assert await source._poll_once() == 15.0
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (192.5, 191.5)
    assert source.cache.get("NOPE") is None
    await source.stop()


async def test_added_ticker_waits_for_next_poll():
    source = await make_source(snapshot_handler({"AAPL": 1.0, "PYPL": 2.0}), tickers=["AAPL"])
    await source._poll_once()
    await source.add_ticker("PYPL")
    assert source.cache.get("PYPL") is None
    await source._poll_once()
    assert source.cache.get_price("PYPL") == 2.0
    await source.stop()


async def test_no_tickers_means_no_request():
    calls: list = []
    source = await make_source(snapshot_handler({}, calls))
    await source._poll_once()
    assert calls == []
    await source.stop()


async def test_errors_keep_last_prices():
    state = {"fail": None}

    def handler(request):
        if state["fail"] == "500":
            return httpx.Response(500)
        if state["fail"] == "timeout":
            raise httpx.ConnectTimeout("timed out")
        if state["fail"] == "garbage":
            return httpx.Response(200, content=b"not json")
        return snapshot_handler({"AAPL": 192.5})(request)

    source = await make_source(handler, tickers=["AAPL"])
    await source._poll_once()
    for failure in ("500", "timeout", "garbage"):
        state["fail"] = failure
        assert await source._poll_once() == 15.0
        assert source.cache.get_price("AAPL") == 192.5
    await source.stop()


async def test_rate_limit_backoff_doubles_caps_and_resets():
    state = {"status": 429}

    def handler(request):
        if state["status"] == 429:
            return httpx.Response(429)
        return snapshot_handler({"AAPL": 1.0})(request)

    source = await make_source(handler, tickers=["AAPL"], poll_interval=15, max_backoff=100)
    assert [await source._poll_once() for _ in range(3)] == [30, 60, 100]
    state["status"] = 200
    assert await source._poll_once() == 15
    state["status"] = 429
    assert await source._poll_once() == 30
    await source.stop()


async def test_bad_key_retries_slowly():
    source = await make_source(lambda r: httpx.Response(401), tickers=["AAPL"], max_backoff=300)
    assert await source._poll_once() == 300
    assert source.mode == "snapshot"
    await source.stop()


# --- error classification (FIX-02) -------------------------------------------

LOGGER = "app.market.massive_source"
UNKNOWN_KEY = {"status": "ERROR", "request_id": "6d0a9768", "error": "Unknown API Key"}


def _messages(caplog, level: int | None = None) -> list[str]:
    return [r.getMessage() for r in caplog.records if level is None or r.levelno == level]


async def test_401_logs_an_authentication_error_naming_the_key(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(
        lambda r: httpx.Response(401, json=UNKNOWN_KEY), tickers=["AAPL"], max_backoff=300
    )
    assert await source._poll_once() == 300
    errors = _messages(caplog, logging.ERROR)
    assert len(errors) == 1
    assert "MASSIVE_API_KEY" in errors[0] and "Unknown API Key" in errors[0]
    assert not any("rate limit" in m for m in _messages(caplog))
    assert "test-key" not in caplog.text
    await source.stop()


async def test_401_with_a_non_json_body_logs_no_detail(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(
        lambda r: httpx.Response(401, content=b"<html>denied</html>"), tickers=["AAPL"]
    )
    await source._poll_once()
    errors = _messages(caplog, logging.ERROR)
    assert len(errors) == 1 and "no detail" in errors[0]
    await source.stop()


async def test_403_in_snapshot_mode_warns_about_snapshot_access(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(
        lambda r: httpx.Response(403, json={"status": "NOT_AUTHORIZED"}), tickers=["AAPL"]
    )
    await source._poll_once()
    assert source.mode == "eod"
    warnings = _messages(caplog, logging.WARNING)
    assert len(warnings) == 1
    assert "snapshot access" in warnings[0] and "NOT_AUTHORIZED" in warnings[0]
    assert _messages(caplog, logging.ERROR) == []
    await source.stop()


async def test_403_in_eod_mode_logs_a_missing_end_of_day_entitlement(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(
        grouped_handler({"2026-12-11": 403}, []),
        tickers=["AAPL"],
        today=lambda: date(2026, 12, 11),
        max_backoff=300,
    )
    await source._poll_once()  # snapshot 403: switch
    caplog.clear()
    assert await source._poll_once() == 300
    errors = _messages(caplog, logging.ERROR)
    assert len(errors) == 1 and "does not include end-of-day data" in errors[0]
    await source.stop()


async def test_429_logs_a_rate_limit_without_key_wording(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(lambda r: httpx.Response(429), tickers=["AAPL"])
    await source._poll_once()
    assert any("rate limit" in m for m in _messages(caplog, logging.WARNING))
    assert not any("MASSIVE_API_KEY" in m for m in _messages(caplog))
    await source.stop()


async def test_other_status_logs_a_transient_warning(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(lambda r: httpx.Response(503), tickers=["AAPL"])
    await source._poll_once()
    warnings = _messages(caplog, logging.WARNING)
    assert len(warnings) == 1 and "HTTP 503" in warnings[0]
    assert _messages(caplog, logging.ERROR) == []
    await source.stop()


async def test_long_provider_error_is_truncated(caplog):
    caplog.set_level(logging.DEBUG, logger=LOGGER)
    source = await make_source(
        lambda r: httpx.Response(401, json={"error": "x" * 500}), tickers=["AAPL"]
    )
    await source._poll_once()
    (error,) = _messages(caplog, logging.ERROR)
    assert "x" * 200 in error and "x" * 201 not in error
    await source.stop()


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({"status": "ERROR", "error": "Unknown API Key", "message": "m"}, "Unknown API Key"),
        ({"status": "ERROR", "error": "", "message": "Plan too low"}, "Plan too low"),
        ({"status": "NOT_AUTHORIZED"}, "NOT_AUTHORIZED"),
        ({}, "no detail"),
        (["not", "a", "dict"], "no detail"),
    ],
)
def test_provider_error_prefers_error_then_message_then_status(body, expected):
    response = httpx.Response(401, json=body)
    assert massive_source._provider_error(response) == expected


# --- end-of-day mode ----------------------------------------------------------


GROUPED = {
    "2026-12-10": {"AAPL": 190.0, "MSFT": 420.0},  # Thursday
    "2026-12-11": {"AAPL": 192.4, "MSFT": 424.1},  # Friday
}


def eod_handler(calls: list):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/v2/snapshot"):
            return httpx.Response(403, json={"status": "NOT_AUTHORIZED"})
        day = request.url.path.rsplit("/", 1)[1]
        calls.append(day)
        results = [{"T": t, "c": c} for t, c in GROUPED.get(day, {}).items()]
        body = {"status": "OK", "resultsCount": len(results)}
        if results:
            body["results"] = results
        return httpx.Response(200, json=body)

    return handler


async def test_403_switches_to_eod_and_walks_back_over_weekend():
    calls: list[str] = []
    today = {"d": date(2026, 12, 13)}  # Sunday
    source = await make_source(
        eod_handler(calls), tickers=["AAPL", "NOPE"], today=lambda: today["d"]
    )

    assert await source._poll_once() == 0.0  # 403 on snapshot
    assert source.mode == "eod"
    assert await source._poll_once() == 3600.0
    assert calls == ["2026-12-11", "2026-12-10"]  # weekend skipped without calls

    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (192.4, 190.0)
    assert entry.to_dict()["timestamp"] == "2026-12-11T21:00:00.000Z"
    assert source.cache.get("NOPE") is None

    # Added ticker is priced at once from loaded data
    await source.add_ticker("MSFT")
    assert source.cache.get_price("MSFT") == 424.1

    # Hourly refresh on the weekend: Friday is already loaded, no calls
    calls.clear()
    await source._poll_once()
    assert calls == []
    assert source.cache.get_price("AAPL") == 192.4

    # Monday's close is published: one call, Friday becomes the reference
    GROUPED["2026-12-14"] = {"AAPL": 195.0}
    today["d"] = date(2026, 12, 14)
    calls.clear()
    try:
        await source._poll_once()
    finally:
        del GROUPED["2026-12-14"]
    assert calls == ["2026-12-14"]
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price, entry.previous_price) == (195.0, 192.4, 192.4)
    assert entry.direction == "up"
    await source.stop()


async def test_eod_with_no_data_at_all_writes_nothing():
    def handler(request):
        if request.url.path.startswith("/v2/snapshot"):
            return httpx.Response(403)
        return httpx.Response(200, json={"status": "OK", "resultsCount": 0})

    source = await make_source(handler, tickers=["AAPL"], today=lambda: date(2026, 12, 14))
    await source._poll_once()
    assert await source._poll_once() == 3600.0
    assert source.cache.get("AAPL") is None
    await source.stop()


def grouped_handler(days: dict[str, dict[str, float] | int], calls: list[str]):
    """Snapshot -> 403. Grouped Daily -> closes for `days`, an HTTP status if the value
    is an int, and no results for any other day."""

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/v2/snapshot"):
            return httpx.Response(403)
        day = request.url.path.rsplit("/", 1)[1]
        calls.append(day)
        value = days.get(day, {})
        if isinstance(value, int):
            return httpx.Response(value)
        results = [{"T": t, "c": c} for t, c in value.items()]
        return httpx.Response(200, json={"status": "OK", "results": results})

    return handler


async def test_eod_403_waits_max_backoff():
    calls: list[str] = []
    source = await make_source(
        grouped_handler({"2026-12-11": 403}, calls),
        tickers=["AAPL"],
        today=lambda: date(2026, 12, 11),
        max_backoff=300,
    )
    await source._poll_once()  # snapshot 403: switch
    assert await source._poll_once() == 300
    assert source.mode == "eod"
    await source.stop()


async def test_eod_429_backs_off_from_error_retry():
    calls: list[str] = []
    source = await make_source(
        grouped_handler({"2026-12-11": 429}, calls),
        tickers=["AAPL"],
        today=lambda: date(2026, 12, 11),
        error_retry=60,
        max_backoff=1000,
    )
    await source._poll_once()
    assert [await source._poll_once() for _ in range(3)] == [120, 240, 480]
    await source.stop()


async def test_weekday_holiday_costs_one_call_and_the_walk_continues():
    calls: list[str] = []
    days = {"2026-12-24": {"AAPL": 2.0}, "2026-12-23": {"AAPL": 1.0}}  # 25th: holiday
    source = await make_source(
        grouped_handler(days, calls), tickers=["AAPL"], today=lambda: date(2026, 12, 25)
    )
    await source._poll_once()
    await source._poll_once()
    assert calls == ["2026-12-25", "2026-12-24", "2026-12-23"]
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (2.0, 1.0)
    await source.stop()


async def test_walk_gives_up_after_max_lookback_days():
    calls: list[str] = []
    source = await make_source(
        grouped_handler({}, calls), tickers=["AAPL"], today=lambda: date(2026, 12, 14)
    )
    await source._poll_once()
    assert await source._poll_once() == 3600.0  # gives up quietly, tries again next hour
    assert MAX_LOOKBACK_DAYS == 10
    # Monday 14th back to Saturday 5th: weekdays only
    assert calls == ["2026-12-14", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08",
                     "2026-12-07"]  # fmt: skip
    assert source.cache.get("AAPL") is None
    await source.stop()


async def test_eod_calls_are_spaced_including_the_first(monkeypatch):
    sleeps: list[float] = []

    async def fake_sleep(seconds):
        sleeps.append(seconds)

    monkeypatch.setattr(massive_source.asyncio, "sleep", fake_sleep)
    calls: list[str] = []
    days = {"2026-12-11": {"AAPL": 2.0}, "2026-12-10": {"AAPL": 1.0}}
    source = await make_source(
        grouped_handler(days, calls),
        tickers=["AAPL"],
        today=lambda: date(2026, 12, 14),
        eod_call_gap=12,
    )
    assert await source._poll_once() == 12  # the 403 itself is spaced from the first call
    await source._poll_once()
    assert calls == ["2026-12-14", "2026-12-11", "2026-12-10"]
    assert sleeps == [12, 12]  # between the three Grouped Daily calls
    await source.stop()


async def test_429_mid_walk_keeps_the_days_already_fetched():
    calls: list[str] = []
    days: dict = {"2026-12-11": {"AAPL": 2.0}, "2026-12-10": 429}
    source = await make_source(
        grouped_handler(days, calls), tickers=["AAPL"], today=lambda: date(2026, 12, 11)
    )
    await source._poll_once()
    assert await source._poll_once() == 120  # 429 on the second day
    assert source.cache.get("AAPL") is None

    days["2026-12-10"] = {"AAPL": 1.0}
    calls.clear()
    await source._poll_once()
    assert calls == ["2026-12-10"]  # Friday is not fetched again
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (2.0, 1.0)
    await source.stop()


async def test_ticker_removed_while_request_in_flight_is_not_written():
    in_flight = asyncio.Event()
    release = asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        in_flight.set()
        await release.wait()
        return snapshot_handler({"AAPL": 1.0, "MSFT": 2.0})(request)

    source = await make_source(handler, tickers=["AAPL", "MSFT"])
    poll = asyncio.create_task(source._poll_once())
    await in_flight.wait()
    await source.remove_ticker("MSFT")
    release.set()
    await poll
    assert source.cache.get_price("AAPL") == 1.0
    assert source.cache.get("MSFT") is None
    await source.stop()
