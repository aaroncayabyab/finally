"""portfolio_view, total_value and reset_portfolio."""

import pytest

from app.database import (
    DEFAULT_WATCHLIST,
    add_chat_message,
    connect,
    get_cash,
    get_history,
    get_positions,
    get_trades,
    get_watchlist_tickers,
    utc_now_iso,
)
from app.services.portfolio import portfolio_view, reset_portfolio, total_value
from app.services.trading import execute_trade
from app.services.watchlist import remove_from_watchlist


def test_fresh_portfolio(market):
    cache, _ = market
    assert portfolio_view(cache) == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }
    assert total_value(cache) == 10000.0


async def test_view_matches_plan_example(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 10, cache, source)
    source.set_price("AAPL", 192.5)
    assert portfolio_view(cache) == {
        "cash_balance": 8100.0,
        "total_value": 10025.0,
        "unrealized_pnl": 25.0,
        "positions": [
            {
                "ticker": "AAPL",
                "quantity": 10.0,
                "avg_cost": 190.0,
                "current_price": 192.5,
                "market_value": 1925.0,
                "unrealized_pnl": 25.0,
                "unrealized_pnl_percent": 1.32,
            }
        ],
    }


async def test_losses_and_several_positions(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 10, cache, source)
    await execute_trade("TSLA", "buy", 2.5, cache, source)
    source.set_price("TSLA", 200.0)
    view = portfolio_view(cache)
    tsla = next(p for p in view["positions"] if p["ticker"] == "TSLA")
    assert tsla["unrealized_pnl"] == -125.0
    assert tsla["unrealized_pnl_percent"] == -20.0
    assert view["unrealized_pnl"] == -125.0
    assert view["total_value"] == pytest.approx(10000.0 - 125.0)
    assert total_value(cache) == view["total_value"]


def test_unpriced_position_has_null_prices_and_counts_at_cost(market):
    cache, _ = market
    with connect() as conn:  # held but never priced, as before Massive's first poll
        conn.execute(
            "INSERT INTO positions (ticker, quantity, avg_cost, updated_at) VALUES (?, ?, ?, ?)",
            ("ZZZZ", 4, 25.0, utc_now_iso()),
        )
    view = portfolio_view(cache)
    (pos,) = view["positions"]
    assert pos["current_price"] is None and pos["market_value"] is None
    assert pos["unrealized_pnl"] is None and pos["unrealized_pnl_percent"] is None
    assert view["total_value"] == 10100.0 and view["unrealized_pnl"] == 0.0
    assert total_value(cache) == 10100.0


async def test_reset_restores_the_seeded_state(market):
    cache, source = market
    await source.add_ticker("PYPL")
    await execute_trade("PYPL", "buy", 10, cache, source)
    await execute_trade("AAPL", "buy", 10, cache, source)
    await remove_from_watchlist("MSFT", source)
    add_chat_message("user", "hello", None)

    view = await reset_portfolio(cache, source)

    assert view == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }
    assert get_cash() == 10000.0 and get_positions() == [] and get_trades() == []
    assert set(get_watchlist_tickers()) == set(DEFAULT_WATCHLIST)
    assert [s["total_value"] for s in get_history()] == [10000.0]
    assert source.get_tickers() == set(DEFAULT_WATCHLIST)  # PYPL dropped, MSFT back
    assert cache.get("PYPL") is None and cache.get("MSFT") is not None
