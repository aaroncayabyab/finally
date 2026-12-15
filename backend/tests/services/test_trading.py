"""execute_trade: validation, fills, edge cases and side effects (PLAN.md §8 Trade Rules)."""

import pytest

from app.database import get_cash, get_history, get_positions, get_trades
from app.services.trading import TradeRejected, TradeValidationError, execute_trade, validate_trade


@pytest.mark.parametrize(
    ("ticker", "side", "quantity", "expected"),
    [
        (" aapl ", "BUY", 10, ("AAPL", "buy", 10.0)),
        ("brk.b", "sell", 0.5, ("BRK.B", "sell", 0.5)),
        ("MSFT", "buy", 1.2345, ("MSFT", "buy", 1.2345)),
        ("MSFT", "buy", 0.0001, ("MSFT", "buy", 0.0001)),
    ],
)
def test_validate_accepts_and_normalizes(ticker, side, quantity, expected):
    assert validate_trade(ticker, side, quantity) == expected


@pytest.mark.parametrize(
    ("ticker", "side", "quantity", "message"),
    [
        ("AAPL1", "buy", 1, "Invalid ticker"),
        ("TOOLONG", "buy", 1, "Invalid ticker"),
        (None, "buy", 1, "Invalid ticker"),
        ("AAPL", "hold", 1, "Invalid side"),
        ("AAPL", None, 1, "Invalid side"),
        ("AAPL", "buy", 0, "greater than 0"),
        ("AAPL", "buy", -1, "greater than 0"),
        ("AAPL", "buy", float("nan"), "greater than 0"),
        ("AAPL", "buy", float("inf"), "greater than 0"),
        ("AAPL", "buy", 1.23456, "4 decimal places"),
        ("AAPL", "buy", "10", "Invalid quantity"),
        ("AAPL", "buy", True, "Invalid quantity"),
        ("AAPL", "buy", None, "Invalid quantity"),
    ],
)
def test_validate_rejects(ticker, side, quantity, message):
    with pytest.raises(TradeValidationError, match=message):
        validate_trade(ticker, side, quantity)


async def test_buy_fills_at_rounded_cache_price(market):
    cache, source = market
    source.set_price("AAPL", 190.004)
    result = await execute_trade("aapl", "buy", 10, cache, source)
    assert result["ticker"] == "AAPL" and result["side"] == "buy"
    assert result["quantity"] == 10 and result["price"] == 190.0
    assert result["cash_balance"] == 8100.0
    assert result["executed_at"].endswith("Z")
    assert get_cash() == pytest.approx(8100.0)
    assert get_positions() == [{"ticker": "AAPL", "quantity": 10.0, "avg_cost": 190.0}]


async def test_buys_update_weighted_average_cost(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 10, cache, source)
    source.set_price("AAPL", 200.0)
    await execute_trade("AAPL", "buy", 10, cache, source)
    (pos,) = get_positions()
    assert pos["quantity"] == 20 and pos["avg_cost"] == pytest.approx(195.0)


async def test_sell_at_a_loss_keeps_avg_cost_and_credits_cash(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 10, cache, source)
    source.set_price("AAPL", 150.0)
    result = await execute_trade("AAPL", "sell", 4, cache, source)
    assert result["price"] == 150.0
    assert result["cash_balance"] == pytest.approx(8100.0 + 600.0)
    (pos,) = get_positions()
    assert pos["quantity"] == 6 and pos["avg_cost"] == 190.0


async def test_fractional_round_trip_closes_the_position(market):
    cache, source = market
    await execute_trade("NVDA", "buy", 0.1, cache, source)
    await execute_trade("NVDA", "buy", 0.2, cache, source)
    await execute_trade("NVDA", "sell", 0.3, cache, source)  # 0.1 + 0.2 != 0.3 in floats
    assert get_positions() == []
    assert get_cash() == pytest.approx(10000.0)


async def test_insufficient_cash(market):
    cache, source = market
    with pytest.raises(TradeRejected, match="Insufficient cash"):
        await execute_trade("NVDA", "buy", 100, cache, source)
    assert get_cash() == 10000.0 and get_positions() == [] and get_trades() == []


async def test_spending_exactly_all_cash_is_allowed(market):
    cache, source = market
    source.set_price("AAPL", 100.0)
    result = await execute_trade("AAPL", "buy", 100, cache, source)
    assert result["cash_balance"] == 0.0


async def test_insufficient_shares(market):
    cache, source = market
    with pytest.raises(TradeRejected, match="Insufficient shares"):
        await execute_trade("AAPL", "sell", 1, cache, source)
    await execute_trade("AAPL", "buy", 2, cache, source)
    with pytest.raises(TradeRejected, match="Insufficient shares"):
        await execute_trade("AAPL", "sell", 2.5, cache, source)
    assert get_positions()[0]["quantity"] == 2


async def test_no_cached_price_is_rejected(market):
    cache, source = market
    with pytest.raises(TradeRejected, match="No price available for ZZZZ"):
        await execute_trade("zzzz", "buy", 1, cache, source)
    assert get_trades() == []


async def test_trade_records_a_snapshot(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 10, cache, source)
    source.set_price("AAPL", 200.0)
    await execute_trade("AAPL", "buy", 1, cache, source)
    values = [s["total_value"] for s in get_history()]
    assert values == [10000.0, pytest.approx(10100.0)]


async def test_closing_sell_stops_pricing_an_unwatched_ticker(market, db_path):
    cache, source = market
    await source.add_ticker("PYPL")  # priced but not on the watchlist, as after a removal
    await execute_trade("PYPL", "buy", 1, cache, source)
    await execute_trade("PYPL", "sell", 0.5, cache, source)
    assert "PYPL" in source.get_tickers()  # still held
    await execute_trade("PYPL", "sell", 0.5, cache, source)
    assert "PYPL" not in source.get_tickers() and cache.get("PYPL") is None


async def test_closing_sell_keeps_pricing_a_watched_ticker(market):
    cache, source = market
    await execute_trade("AAPL", "buy", 1, cache, source)
    await execute_trade("AAPL", "sell", 1, cache, source)
    assert "AAPL" in source.get_tickers() and cache.get("AAPL") is not None


async def test_snapshot_failure_does_not_fail_the_trade(market, monkeypatch):
    cache, source = market

    def boom(_value):
        raise RuntimeError("disk full")

    monkeypatch.setattr("app.services.trading.record_snapshot", boom)
    result = await execute_trade("AAPL", "buy", 1, cache, source)
    assert result["price"] == 190.0 and len(get_trades()) == 1
