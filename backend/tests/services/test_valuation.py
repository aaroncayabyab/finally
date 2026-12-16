# backend/tests/services/test_valuation.py
"""Portfolio valuation: the PLAN.md §8 example, nulls for unpriced holdings, rounding."""

from decimal import ROUND_HALF_UP, Decimal

from app.database import read_transaction
from app.services.valuation import PositionRow, read_holdings, value_portfolio

POSITION_KEYS = {
    "ticker",
    "quantity",
    "avg_cost",
    "current_price",
    "market_value",
    "unrealized_pnl",
    "unrealized_pnl_percent",
}


def test_plan_example_is_reproduced_exactly():
    view = value_portfolio(8100.0, [PositionRow("AAPL", 10.0, 190.0)], {"AAPL": 192.5})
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
    view = value_portfolio(10000.0, [], {})
    assert view.to_dict() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }


def test_unpriced_position_is_null_and_totals_are_null():
    rows = [PositionRow("AAPL", 10.0, 190.0), PositionRow("PYPL", 2.0, 60.0)]
    out = value_portfolio(5000.0, rows, {"AAPL": 192.5}).to_dict()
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
    out = value_portfolio(0.0, rows, prices).to_dict()
    assert [p["ticker"] for p in out["positions"]] == ["AAPL", "MSFT", "TSLA"]


def test_quantity_and_avg_cost_are_reported_to_four_places_half_up():
    rows = [PositionRow("AAPL", 0.12345, 190.123456)]
    out = value_portfolio(0.0, rows, {"AAPL": 190.0}).to_dict()
    position = out["positions"][0]
    assert position["quantity"] == 0.1235
    assert position["avg_cost"] == 190.1235


def test_market_value_rounds_half_up_to_cents():
    out = value_portfolio(0.0, [PositionRow("ZZZZ", 0.5, 0.01)], {"ZZZZ": 0.01})
    position = out.to_dict()["positions"][0]
    assert position["market_value"] == 0.01  # 0.005 -> 0.01, not banker's 0.00
    assert position["unrealized_pnl"] == 0.0
    assert out.total_value == 0.01


def test_losses_are_negative():
    out = value_portfolio(0.0, [PositionRow("AAPL", 10.0, 200.0)], {"AAPL": 190.0})
    position = out.to_dict()["positions"][0]
    assert position["unrealized_pnl"] == -100.0
    assert position["unrealized_pnl_percent"] == -5.0
    assert out.unrealized_pnl == -100.0


def test_pnl_uses_the_reported_four_place_average_cost():
    # 100 @ $100.00 then 200 @ $100.01: the stored average is 100.00666..., reported 100.0067.
    # P&L comes from the reported average, so a client recomputing from the body gets these cents
    # (review WR-04). The full-precision average gave -2.00 here.
    out = value_portfolio(0.0, [PositionRow("AAPL", 300.0, 100.00666666666667)], {"AAPL": 100.0})
    position = out.to_dict()["positions"][0]
    assert position["avg_cost"] == 100.0067
    assert position["market_value"] == 30000.0
    assert position["unrealized_pnl"] == -2.01
    assert position["unrealized_pnl_percent"] == -0.01
    assert out.unrealized_pnl == -2.01


def _cents(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), ROUND_HALF_UP)


def test_each_position_is_consistent_with_its_own_reported_fields():
    rows = [
        PositionRow("AAPL", 300.0, 100.00666666666667),
        PositionRow("MSFT", 7.0, 412.3456789),
        PositionRow("NVDA", 0.3333, 123.45678),
    ]
    prices = {"AAPL": 100.0, "MSFT": 415.27, "NVDA": 120.01}
    for position in value_portfolio(0.0, rows, prices).to_dict()["positions"]:
        quantity = Decimal(str(position["quantity"]))
        avg_cost = Decimal(str(position["avg_cost"]))
        current = Decimal(str(position["current_price"]))
        market_value = _cents(quantity * current)
        assert Decimal(str(position["market_value"])) == market_value, position["ticker"]
        expected_pnl = market_value - _cents(quantity * avg_cost)
        assert Decimal(str(position["unrealized_pnl"])) == expected_pnl, position["ticker"]


def test_read_holdings_on_a_fresh_database(db_path):
    with read_transaction() as conn:
        cash, rows = read_holdings(conn)
    assert cash == 10000.0
    assert rows == []
