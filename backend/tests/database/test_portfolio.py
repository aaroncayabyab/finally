import threading

import pytest

from app.database import (
    InsufficientCash,
    InsufficientShares,
    TradeRejected,
    add_watchlist,
    apply_trade,
    connect,
    get_cash,
    get_position_tickers,
    get_positions,
    get_trades,
    get_watchlist_tickers,
    remove_watchlist,
)


def test_starting_state(db_path):
    assert get_cash() == 10000.0
    assert get_positions() == []
    assert get_trades() == []


def test_buy_updates_cash_position_and_log(db_path):
    result = apply_trade("AAPL", "buy", 10, 190.0)
    assert result["ticker"] == "AAPL" and result["side"] == "buy"
    assert result["quantity"] == 10 and result["price"] == 190.0
    assert result["cash_balance"] == pytest.approx(8100.0)
    assert result["executed_at"].endswith("Z")
    assert get_cash() == pytest.approx(8100.0)
    assert get_positions() == [{"ticker": "AAPL", "quantity": 10, "avg_cost": 190.0}]
    assert get_trades() == [
        {"ticker": "AAPL", "side": "buy", "quantity": 10, "price": 190.0,
         "executed_at": result["executed_at"]}
    ]


def test_buys_weight_average_cost(db_path):
    apply_trade("AAPL", "buy", 10, 100.0)
    apply_trade("AAPL", "buy", 30, 200.0)
    [pos] = get_positions()
    assert pos["quantity"] == 40
    assert pos["avg_cost"] == pytest.approx((10 * 100 + 30 * 200) / 40)


def test_sell_keeps_average_cost_and_credits_cash(db_path):
    apply_trade("AAPL", "buy", 10, 100.0)
    result = apply_trade("AAPL", "sell", 4, 80.0)  # selling at a loss
    assert result["cash_balance"] == pytest.approx(10000 - 1000 + 320)
    assert get_positions() == [{"ticker": "AAPL", "quantity": 6, "avg_cost": 100.0}]


def test_selling_everything_deletes_position(db_path):
    apply_trade("AAPL", "buy", 10, 100.0)
    apply_trade("AAPL", "sell", 10, 120.0)
    assert get_positions() == []
    assert get_position_tickers() == []
    assert get_cash() == pytest.approx(10200.0)
    assert len(get_trades()) == 2


def test_fractional_float_noise_closes_position(db_path):
    apply_trade("AAPL", "buy", 0.1, 100.0)
    apply_trade("AAPL", "buy", 0.2, 100.0)
    apply_trade("AAPL", "sell", 0.3, 100.0)  # 0.1 + 0.2 - 0.3 != 0 in floats
    assert get_positions() == []


def test_insufficient_cash_changes_nothing(db_path):
    with pytest.raises(InsufficientCash) as exc:
        apply_trade("AAPL", "buy", 100, 190.0)
    assert isinstance(exc.value, TradeRejected)
    assert str(exc.value) == "Insufficient cash"
    assert get_cash() == 10000.0
    assert get_positions() == [] and get_trades() == []


def test_spending_exactly_all_cash_is_allowed(db_path):
    result = apply_trade("AAPL", "buy", 50, 200.0)
    assert result["cash_balance"] == 0.0


def test_selling_more_than_owned_is_rejected(db_path):
    apply_trade("AAPL", "buy", 5, 100.0)
    with pytest.raises(InsufficientShares) as exc:
        apply_trade("AAPL", "sell", 6, 100.0)
    assert str(exc.value) == "Insufficient shares"
    assert get_positions()[0]["quantity"] == 5
    assert get_cash() == pytest.approx(9500.0)


def test_selling_unheld_ticker_is_rejected(db_path):
    with pytest.raises(InsufficientShares):
        apply_trade("TSLA", "sell", 1, 100.0)
    assert get_trades() == []


@pytest.mark.parametrize(
    "side,qty,price", [("hold", 1, 1), ("buy", 0, 1), ("buy", -1, 1), ("sell", 1, 0)]
)
def test_invalid_arguments(db_path, side, qty, price):
    with pytest.raises(ValueError):
        apply_trade("AAPL", side, qty, price)


def test_concurrent_trades_never_overspend(db_path):
    """Overlapping buys serialize: 20 threads each try to spend $1000 of $10000."""
    results = []

    def buy():
        try:
            apply_trade("AAPL", "buy", 10, 100.0)
            results.append("ok")
        except InsufficientCash:
            results.append("rejected")

    threads = [threading.Thread(target=buy) for _ in range(20)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert results.count("ok") == 10 and results.count("rejected") == 10
    assert get_cash() == pytest.approx(0.0)
    assert get_positions()[0]["quantity"] == 100
    with connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0] == 10


def test_watchlist_add_and_remove(db_path):
    assert add_watchlist("PYPL") is True
    assert add_watchlist("PYPL") is False
    assert get_watchlist_tickers().count("PYPL") == 1
    assert remove_watchlist("PYPL") is True
    assert remove_watchlist("PYPL") is False
    assert "PYPL" not in get_watchlist_tickers()


def test_removing_held_ticker_from_watchlist_keeps_position(db_path):
    apply_trade("AAPL", "buy", 1, 100.0)
    remove_watchlist("AAPL")
    assert "AAPL" not in get_watchlist_tickers()
    assert get_position_tickers() == ["AAPL"]
