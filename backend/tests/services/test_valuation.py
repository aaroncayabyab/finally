# backend/tests/services/test_valuation.py
"""Portfolio valuation: the PLAN.md §8 example, nulls for unpriced holdings, rounding."""

import importlib

from app.database import read_transaction

POSITION_KEYS = {
    "ticker",
    "quantity",
    "avg_cost",
    "current_price",
    "market_value",
    "unrealized_pnl",
    "unrealized_pnl_percent",
}


def _valuation():
    """The module under test, imported per test so a missing name fails the test, not
    collection."""
    return importlib.import_module("app.services.valuation")


def PositionRow(ticker, quantity, avg_cost):  # noqa: N802 - mirrors the dataclass name
    return _valuation().PositionRow(ticker, quantity, avg_cost)


def test_plan_example_is_reproduced_exactly():
    view = _valuation().value_portfolio(8100.0, [PositionRow("AAPL", 10.0, 190.0)], {"AAPL": 192.5})
    assert view.to_dict() == {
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


def test_no_positions_means_total_equals_cash_and_zero_pnl():
    view = _valuation().value_portfolio(10000.0, [], {})
    assert view.to_dict() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }


def test_unpriced_position_is_null_and_totals_are_null():
    rows = [PositionRow("AAPL", 10.0, 190.0), PositionRow("PYPL", 2.0, 60.0)]
    out = _valuation().value_portfolio(5000.0, rows, {"AAPL": 192.5}).to_dict()
    assert out["total_value"] is None
    assert out["unrealized_pnl"] is None
    assert out["cash_balance"] == 5000.0
    aapl, pypl = out["positions"]
    assert set(pypl) == POSITION_KEYS
    assert pypl["quantity"] == 2.0
    assert pypl["avg_cost"] == 60.0
    for key in ("current_price", "market_value", "unrealized_pnl", "unrealized_pnl_percent"):
        assert pypl[key] is None, key  # never $0, never the average cost
    assert aapl["market_value"] == 1925.0
    assert aapl["unrealized_pnl"] == 25.0
    assert aapl["unrealized_pnl_percent"] == 1.32


def test_positions_are_ordered_by_ticker():
    rows = [PositionRow("TSLA", 1.0, 1.0), PositionRow("AAPL", 1.0, 1.0), PositionRow("MSFT", 1, 1)]
    prices = {"AAPL": 1.0, "MSFT": 1.0, "TSLA": 1.0}
    out = _valuation().value_portfolio(0.0, rows, prices).to_dict()
    assert [p["ticker"] for p in out["positions"]] == ["AAPL", "MSFT", "TSLA"]


def test_quantity_and_avg_cost_are_reported_to_four_places_half_up():
    out = (
        _valuation()
        .value_portfolio(0.0, [PositionRow("AAPL", 0.12345, 190.123456)], {"AAPL": 190.0})
        .to_dict()
    )
    position = out["positions"][0]
    assert position["quantity"] == 0.1235
    assert position["avg_cost"] == 190.1235


def test_market_value_rounds_half_up_to_cents():
    out = _valuation().value_portfolio(0.0, [PositionRow("ZZZZ", 0.5, 0.01)], {"ZZZZ": 0.01})
    position = out.to_dict()["positions"][0]
    assert position["market_value"] == 0.01  # 0.005 -> 0.01, not banker's 0.00
    assert position["unrealized_pnl"] == 0.0
    assert out.total_value == 0.01


def test_losses_are_negative():
    out = _valuation().value_portfolio(0.0, [PositionRow("AAPL", 10.0, 200.0)], {"AAPL": 190.0})
    position = out.to_dict()["positions"][0]
    assert position["unrealized_pnl"] == -100.0
    assert position["unrealized_pnl_percent"] == -5.0
    assert out.unrealized_pnl == -100.0


def test_read_holdings_on_a_fresh_database(db_path):
    with read_transaction() as conn:
        cash, rows = _valuation().read_holdings(conn)
    assert cash == 10000.0
    assert rows == []
