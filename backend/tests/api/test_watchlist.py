# backend/tests/api/test_watchlist.py
"""GET/POST /api/watchlist and DELETE /api/watchlist/{ticker} (PLAN.md §8, D-01).

Every change goes through Portfolio, which re-syncs the priced set to watchlist ∪ positions
after its commit, so a removed but held ticker keeps streaming.
"""

import asyncio
import json
from collections.abc import Iterable
from itertools import islice, product
from string import ascii_uppercase

import pytest

from app.database import DEFAULT_WATCHLIST, connect
from app.market import MarketDataSource, PriceCache
from app.services.portfolio import Portfolio
from tests.asgi import read_stream

WATCHLIST = "/api/watchlist"
TRADE = "/api/portfolio/trade"
EVIL = {"Origin": "https://evil.example"}
ENTRY_KEYS = {"ticker", "price", "previous_price", "reference_price"}


def watch_rows(ticker: str) -> int:
    with connect() as conn:
        return conn.execute(
            "SELECT COUNT(*) FROM watchlist WHERE ticker = ?", (ticker,)
        ).fetchone()[0]


async def listed(client) -> list[dict[str, object]]:
    resp = await client.get(WATCHLIST)
    assert resp.status_code == 200
    return resp.json()["tickers"]


async def trade(client, ticker: str, quantity: float, side: str = "buy") -> None:
    resp = await client.post(TRADE, json={"ticker": ticker, "quantity": quantity, "side": side})
    assert resp.status_code == 200, resp.text


async def next_prices_event(app) -> list[dict[str, object]]:
    """The first data event of a fresh SSE connection (the full current state)."""
    _, _, chunks = await read_stream(app, "/api/stream/prices", 2)
    data = chunks[1]
    assert data.startswith("data: ")
    return json.loads(data.removeprefix("data: "))["prices"]


def priced(app) -> set[str]:
    return app.state.market_source.get_tickers()


# --- GET /api/watchlist ---


async def test_defaults_are_listed_in_plan_order_with_cached_prices(client, frozen_cache):
    tickers = await listed(client)
    assert [t["ticker"] for t in tickers] == list(DEFAULT_WATCHLIST)
    for item in tickers:
        assert set(item) == ENTRY_KEYS
        entry = frozen_cache.get(item["ticker"])
        assert item["price"] == round(entry.price, 2)
        assert item["previous_price"] == round(entry.previous_price, 2)
        assert item["reference_price"] == round(entry.reference_price, 2)


async def test_prices_match_the_sse_event_and_come_from_one_entry(
    client, running_app, frozen_cache
):
    frozen_cache.update("AAPL", 190.004, 189.996)
    frozen_cache.update("AAPL", 190.126, 189.996)  # previous_price is now 190.004
    item = next(t for t in await listed(client) if t["ticker"] == "AAPL")
    assert item == {
        "ticker": "AAPL",
        "price": 190.13,
        "previous_price": 190.0,
        "reference_price": 190.0,
    }
    sse = next(p for p in await next_prices_event(running_app) if p["ticker"] == "AAPL")
    assert {k: sse[k] for k in ("price", "previous_price", "reference_price")} == {
        k: item[k] for k in ("price", "previous_price", "reference_price")
    }


async def test_watched_ticker_without_a_cache_entry_has_null_prices(client, frozen_cache):
    frozen_cache.remove("AAPL")
    item = next(t for t in await listed(client) if t["ticker"] == "AAPL")
    assert item == {
        "ticker": "AAPL",
        "price": None,
        "previous_price": None,
        "reference_price": None,
    }


async def test_empty_watchlist_and_empty_stream(client, running_app):
    for ticker in DEFAULT_WATCHLIST:
        assert (await client.delete(f"{WATCHLIST}/{ticker}")).status_code == 204
    assert (await client.get(WATCHLIST)).json() == {"tickers": []}
    assert priced(running_app) == set()
    _, _, chunks = await read_stream(running_app, "/api/stream/prices", 2)
    assert chunks[1] == 'data: {"prices":[]}\n\n'


# --- POST /api/watchlist ---


async def test_add_normalizes_returns_the_entry_and_appends(client, running_app):
    resp = await client.post(WATCHLIST, json={"ticker": " pypl "})
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == ENTRY_KEYS
    assert body["ticker"] == "PYPL"
    for key in ("price", "previous_price", "reference_price"):
        assert isinstance(body[key], float) and body[key] > 0  # the simulator prices at once
    assert [t["ticker"] for t in await listed(client)][-1] == "PYPL"
    assert "PYPL" in priced(running_app)


async def test_adding_a_watched_ticker_is_a_no_op(client):
    resp = await client.post(WATCHLIST, json={"ticker": "AAPL"})
    assert resp.status_code == 200
    assert resp.json()["ticker"] == "AAPL"
    assert watch_rows("AAPL") == 1
    assert [t["ticker"] for t in await listed(client)] == list(DEFAULT_WATCHLIST)


async def test_concurrent_adds_of_one_ticker_leave_one_row(client):
    responses = await asyncio.gather(
        client.post(WATCHLIST, json={"ticker": "ZZZZ"}),
        client.post(WATCHLIST, json={"ticker": "ZZZZ"}),
    )
    assert [r.status_code for r in responses] == [200, 200]
    assert all(r.json()["ticker"] == "ZZZZ" for r in responses)
    assert watch_rows("ZZZZ") == 1


async def test_add_rejects_a_malformed_ticker(client):
    resp = await client.post(WATCHLIST, json={"ticker": "a1"})
    assert resp.status_code == 422
    assert isinstance(resp.json()["detail"], str)


async def test_cross_origin_add_is_rejected_and_adds_nothing(client):
    resp = await client.post(WATCHLIST, json={"ticker": "PYPL"}, headers=EVIL)
    assert resp.status_code == 403
    assert watch_rows("PYPL") == 0


def tickers(count: int) -> Iterable[str]:
    """`count` distinct valid tickers that are not defaults: QAA, QAB, ..."""
    return islice(("Q" + a + b for a, b in product(ascii_uppercase, repeat=2)), count)


async def test_there_is_no_watchlist_size_cap(client, frozen_cache):
    added = list(tickers(50))
    for ticker in added:
        assert (await client.post(WATCHLIST, json={"ticker": ticker})).status_code == 200
    names = [t["ticker"] for t in await listed(client)]
    assert len(names) == len(DEFAULT_WATCHLIST) + 50
    assert names[len(DEFAULT_WATCHLIST) :] == added


class NeverPricesSource(MarketDataSource):
    """Massive before its first poll: records tickers, never writes the cache."""

    name = "stub"

    def __init__(self, cache: PriceCache) -> None:
        super().__init__(cache)
        self.tickers: set[str] = set()

    async def start(self, tickers: Iterable[str]) -> None:
        self.tickers = set(tickers)

    async def stop(self) -> None:
        pass

    async def add_ticker(self, ticker: str) -> None:
        self.tickers.add(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        self.tickers.discard(ticker)

    def get_tickers(self) -> set[str]:
        return set(self.tickers)


async def test_add_before_the_first_poll_returns_null_prices(db_path):
    cache = PriceCache()
    source = NeverPricesSource(cache)
    portfolio = Portfolio(cache, source)
    entry = await portfolio.add_to_watchlist("PYPL")
    assert entry == {
        "ticker": "PYPL",
        "price": None,
        "previous_price": None,
        "reference_price": None,
    }
    assert "PYPL" in source.get_tickers()


# --- DELETE /api/watchlist/{ticker} ---


async def test_delete_twice_is_204_then_404(client, running_app):
    await client.post(WATCHLIST, json={"ticker": "PYPL"})
    resp = await client.delete(f"{WATCHLIST}/pypl")
    assert resp.status_code == 204
    assert resp.content == b""
    assert watch_rows("PYPL") == 0
    assert "PYPL" not in priced(running_app)
    resp = await client.delete(f"{WATCHLIST}/pypl")
    assert resp.status_code == 404
    assert resp.json() == {"detail": "PYPL is not on the watchlist"}


async def test_concurrent_deletes_return_one_204_and_one_404(client):
    await client.post(WATCHLIST, json={"ticker": "PYPL"})
    responses = await asyncio.gather(
        client.delete(f"{WATCHLIST}/PYPL"), client.delete(f"{WATCHLIST}/PYPL")
    )
    assert sorted(r.status_code for r in responses) == [204, 404]


async def test_delete_rejects_a_malformed_ticker(client):
    resp = await client.delete(f"{WATCHLIST}/a1")
    assert resp.status_code == 422
    assert isinstance(resp.json()["detail"], str)


async def test_cross_origin_delete_is_rejected_and_removes_nothing(client):
    resp = await client.delete(f"{WATCHLIST}/AAPL", headers=EVIL)
    assert resp.status_code == 403
    assert watch_rows("AAPL") == 1


# --- priced set: watchlist ∪ positions ---


async def test_removed_but_held_ticker_keeps_streaming_until_sold(
    client, running_app, frozen_cache
):
    await client.post(WATCHLIST, json={"ticker": "PYPL"})
    await trade(client, "PYPL", 1)
    assert (await client.delete(f"{WATCHLIST}/PYPL")).status_code == 204
    assert "PYPL" in priced(running_app)
    assert "PYPL" in {p["ticker"] for p in await next_prices_event(running_app)}
    await trade(client, "PYPL", 1, side="sell")
    assert "PYPL" not in priced(running_app)
    assert "PYPL" not in {p["ticker"] for p in await next_prices_event(running_app)}


async def test_dust_closed_position_stops_being_priced(client, running_app, frozen_cache):
    await client.post(WATCHLIST, json={"ticker": "PYPL"})
    await trade(client, "PYPL", 0.1)
    await trade(client, "PYPL", 0.2)
    assert (await client.delete(f"{WATCHLIST}/PYPL")).status_code == 204
    await trade(client, "PYPL", 0.3, side="sell")
    with connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM positions").fetchone()[0] == 0
    assert "PYPL" not in priced(running_app)


@pytest.mark.parametrize("watched", [True, False])
async def test_selling_the_last_share_keeps_only_watched_tickers_priced(
    client, running_app, frozen_cache, watched
):
    frozen_cache.update("ZZZZ", 10.0, 10.0)
    if watched:
        await client.post(WATCHLIST, json={"ticker": "ZZZZ"})
    await trade(client, "ZZZZ", 1)
    assert "ZZZZ" in priced(running_app)
    await trade(client, "ZZZZ", 1, side="sell")
    assert ("ZZZZ" in priced(running_app)) is watched
