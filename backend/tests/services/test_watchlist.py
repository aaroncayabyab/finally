"""Watchlist service: reads, add/remove and pricing sync."""

import pytest

from app.database import DEFAULT_WATCHLIST, get_watchlist_tickers
from app.market import InvalidTickerError
from app.services.trading import execute_trade
from app.services.watchlist import (
    NotOnWatchlist,
    add_to_watchlist,
    remove_from_watchlist,
    watchlist_view,
)


def test_view_lists_the_default_watchlist_with_prices(market):
    cache, source = market
    source.set_price("AAPL", 192.506)
    view = watchlist_view(cache)
    assert sorted(t["ticker"] for t in view["tickers"]) == sorted(DEFAULT_WATCHLIST)
    aapl = next(t for t in view["tickers"] if t["ticker"] == "AAPL")
    assert aapl == {
        "ticker": "AAPL",
        "price": 192.51,
        "previous_price": 190.0,
        "reference_price": 190.0,
    }


async def test_add_normalizes_prices_and_is_idempotent(market):
    cache, source = market
    item = await add_to_watchlist(" pypl ", cache, source)
    assert item == {
        "ticker": "PYPL",
        "price": 70.0,
        "previous_price": 70.0,
        "reference_price": 70.0,
    }
    assert "PYPL" in source.get_tickers()
    again = await add_to_watchlist("PYPL", cache, source)
    assert again == item
    assert get_watchlist_tickers().count("PYPL") == 1


async def test_add_unpriced_ticker_returns_nulls(market):
    cache, source = market  # FakeSource has no price for ZZZZ, like Massive before a poll
    item = await add_to_watchlist("ZZZZ", cache, source)
    assert item == {
        "ticker": "ZZZZ",
        "price": None,
        "previous_price": None,
        "reference_price": None,
    }
    assert watchlist_view(cache)["tickers"][-1] == item


async def test_add_invalid_ticker(market):
    cache, source = market
    with pytest.raises(InvalidTickerError):
        await add_to_watchlist("123", cache, source)


async def test_remove_stops_pricing(market):
    cache, source = market
    await remove_from_watchlist("aapl", source)
    assert "AAPL" not in get_watchlist_tickers()
    assert "AAPL" not in source.get_tickers() and cache.get("AAPL") is None


async def test_remove_keeps_pricing_a_held_ticker(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 1, cache, source)
    await remove_from_watchlist("AAPL", source)
    assert "AAPL" in source.get_tickers() and cache.get("AAPL") is not None


async def test_remove_absent_ticker(market):
    _, source = market
    with pytest.raises(NotOnWatchlist, match="PYPL is not on the watchlist"):
        await remove_from_watchlist("PYPL", source)
    with pytest.raises(InvalidTickerError):
        await remove_from_watchlist("!!", source)
