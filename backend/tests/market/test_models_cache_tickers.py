# backend/tests/market/test_models_cache_tickers.py
from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.market import InvalidTickerError, PriceCache, normalize_ticker
from app.market.models import format_timestamp

TS = datetime(2026, 12, 11, 15, 30, 0, 500000, tzinfo=UTC)


def test_first_update_is_flat_and_previous_tracks_old_price():
    cache = PriceCache()
    first = cache.update("AAPL", 190.0, 190.0, TS)
    assert first.previous_price == 190.0
    assert first.direction == "flat"

    up = cache.update("AAPL", 190.5, 190.0, TS)
    assert up.previous_price == 190.0
    assert up.direction == "up"
    assert cache.update("AAPL", 190.1, 190.0, TS).direction == "down"


def test_change_percent_and_wire_format():
    cache = PriceCache()
    cache.update("AAPL", 192.31, 190.0, TS)
    entry = cache.update("AAPL", 192.4999, 190.0, TS)
    assert entry.change_percent == pytest.approx((192.4999 - 190) / 190 * 100)
    assert entry.to_dict() == {
        "ticker": "AAPL",
        "price": 192.5,
        "previous_price": 192.31,
        "reference_price": 190.0,
        "direction": "up",
        "timestamp": "2026-12-11T15:30:00.500Z",
    }


def test_zero_reference_price_does_not_divide_by_zero():
    assert PriceCache().update("X", 1.0, 0.0).change_percent == 0.0


def test_remove_clear_version_and_snapshot_copy():
    cache = PriceCache()
    v0 = cache.version
    cache.update("AAPL", 1.0, 1.0)
    cache.update("MSFT", 2.0, 2.0)
    assert cache.version == v0 + 2

    snapshot = cache.get_all()
    cache.remove("AAPL")
    assert "AAPL" in snapshot and "AAPL" not in cache
    assert cache.get("AAPL") is None and cache.get_price("AAPL") is None

    v1 = cache.version
    cache.remove("AAPL")  # already gone: no change
    assert cache.version == v1
    cache.clear()
    assert len(cache) == 0


@pytest.mark.parametrize(("raw", "expected"), [("aapl ", "AAPL"), ("brk.b", "BRK.B"), ("V", "V")])
def test_normalize_valid(raw, expected):
    assert normalize_ticker(raw) == expected


@pytest.mark.parametrize("raw", ["", "  ", "TOOLONG", "AB1", "A.BCD", "$AAPL", "BRK.", None])
def test_normalize_invalid(raw):
    with pytest.raises(InvalidTickerError):
        normalize_ticker(raw)


def test_timestamps_are_always_written_as_utc():
    naive = datetime(2026, 12, 11, 15, 30, 0, 500000)
    new_york = datetime(2026, 12, 11, 10, 30, 0, 500000, tzinfo=timezone(timedelta(hours=-5)))
    assert format_timestamp(naive) == "2026-12-11T15:30:00.500Z"
    assert format_timestamp(new_york) == "2026-12-11T15:30:00.500Z"


def test_snapshot_reads_version_and_prices_together():
    cache = PriceCache()
    cache.update("AAPL", 1.0, 1.0)
    version, prices = cache.snapshot()
    assert version == cache.version
    assert set(prices) == {"AAPL"}
    cache.update("MSFT", 2.0, 2.0)
    assert set(prices) == {"AAPL"}  # a copy
