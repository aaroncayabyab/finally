# backend/tests/services/test_trading.py
"""Every trade rule of PLAN.md §8 (Trade Rules), plus the PORT-05 fill rule.

Rule tests call apply_trade inside one transaction() on a fresh database, with Decimal
inputs and a fixed timestamp. Portfolio tests go through the service, which reads the fill
from the price cache. A rejected trade must change nothing: each rejection test compares
the whole account (cash, positions, trades) before and after.
"""

import json
from decimal import Decimal

import pytest

from app.database import DEFAULT_USER, connect, transaction
from app.errors import TradeRejected
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.market.stream import format_prices_event
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers
from app.services.trading import Side, TradeResult, apply_trade

NOW = "2026-12-11T15:30:00Z"


# --- helpers ---


def set_cash(amount: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE users_profile SET cash_balance = ? WHERE id = ?",
            (float(Decimal(amount)), DEFAULT_USER),
        )


def trade(ticker: str, side: Side, quantity: str, fill: str) -> TradeResult:
    """One trade in its own BEGIN IMMEDIATE transaction, as the service runs it."""
    with transaction() as conn:
        return apply_trade(conn, ticker, side, Decimal(quantity), Decimal(fill), NOW)


def cash() -> float:
    with connect() as conn:
        return conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (DEFAULT_USER,)
        ).fetchone()[0]


def positions() -> list[tuple]:
    """(ticker, quantity, avg_cost) for every open position."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT ticker, quantity, avg_cost FROM positions ORDER BY ticker"
        ).fetchall()
    return [tuple(r) for r in rows]


def trades() -> list[tuple]:
    """(ticker, side, quantity, price) for every trade row, oldest first."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT ticker, side, quantity, price FROM trades ORDER BY id"
        ).fetchall()
    return [tuple(r) for r in rows]


def account() -> tuple:
    """Everything a trade may write, for before/after comparisons."""
    return cash(), positions(), trades()


@pytest.fixture
async def priced(db_path):
    """A started simulator that will not tick during the test, and its cache."""
    source = SimulatorDataSource(PriceCache(), update_interval=10, seed=1)
    await source.start(priced_tickers())
    yield source, source.cache
    await source.stop()


# --- buys ---


def test_buy_debits_cash_and_opens_a_position(db_path):
    result = trade("AAPL", "buy", "10", "190.00")
    assert result.cash_balance == Decimal("8100.00")
    assert cash() == 8100.0
    assert positions() == [("AAPL", 10.0, 190.0)]
    assert trades() == [("AAPL", "buy", 10.0, 190.0)]


def test_buys_update_the_weighted_average_cost(db_path):
    trade("AAPL", "buy", "10", "190")
    trade("AAPL", "buy", "10", "200")
    assert positions() == [("AAPL", 20.0, 195.0)]


def test_weighted_average_with_fractional_quantities(db_path):
    trade("MSFT", "buy", "0.5", "100")
    trade("MSFT", "buy", "1.5", "200")
    assert positions() == [("MSFT", 2.0, 175.0)]


def test_buy_with_exactly_all_cash_succeeds_and_leaves_zero(db_path):
    set_cash("1900.00")
    result = trade("AAPL", "buy", "10", "190.00")
    assert result.cash_balance == Decimal("0.00")
    assert cash() == 0.0
    assert positions() == [("AAPL", 10.0, 190.0)]


def test_buy_one_cent_short_is_rejected_and_changes_nothing(db_path):
    set_cash("1899.99")
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient cash$"):
        trade("AAPL", "buy", "10", "190.00")
    assert account() == before
    assert before == (1899.99, [], [])


def test_cost_rounds_half_up_to_the_cent(db_path):
    # 0.5 × 0.01 = 0.005: half-up gives 0.01, banker's rounding would give 0.00
    result = trade("PENNY", "buy", "0.5", "0.01")
    assert result.cash_balance == Decimal("9999.99")
    assert cash() == 9999.99


def test_four_decimal_quantity_is_stored_exactly(db_path):
    # 0.1234 × 190.13 = 23.462042, which rounds to 23.46
    trade("AAPL", "buy", "0.1234", "190.13")
    assert positions() == [("AAPL", 0.1234, 190.13)]
    assert cash() == 9976.54


def test_identical_buys_are_never_deduplicated(db_path):
    trade("AAPL", "buy", "2", "190.00")
    trade("AAPL", "buy", "2", "190.00")
    assert trades() == [("AAPL", "buy", 2.0, 190.0), ("AAPL", "buy", 2.0, 190.0)]
    assert positions() == [("AAPL", 4.0, 190.0)]
    assert cash() == 9240.0


# --- sells ---


def test_sell_at_a_loss_keeps_the_average_cost_and_credits_cash(db_path):
    trade("AAPL", "buy", "10", "200")
    result = trade("AAPL", "sell", "5", "150")
    assert result.cash_balance == Decimal("8750.00")
    assert cash() == 8750.0
    assert positions() == [("AAPL", 5.0, 200.0)]
    assert trades()[-1] == ("AAPL", "sell", 5.0, 150.0)


def test_selling_the_whole_position_deletes_it(db_path):
    trade("AAPL", "buy", "10", "190")
    trade("AAPL", "sell", "10", "195")
    assert positions() == []
    assert cash() == 10050.0
    assert len(trades()) == 2


def test_fractional_buys_then_full_sell_leave_no_dust_position(db_path):
    trade("AAPL", "buy", "0.1", "190")
    trade("AAPL", "buy", "0.2", "190")
    assert positions() == [("AAPL", 0.3, 190.0)]
    trade("AAPL", "sell", "0.3", "190")
    assert positions() == []
    assert cash() == 10000.0


def test_selling_more_than_held_is_rejected_and_changes_nothing(db_path):
    trade("AAPL", "buy", "5", "190")
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        trade("AAPL", "sell", "5.0001", "190")
    assert account() == before


def test_selling_with_no_position_is_rejected_and_writes_no_row(db_path):
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        trade("AAPL", "sell", "1", "190")
    assert account() == before == (10000.0, [], [])


# --- oversize quantities (CR-01) ---


@pytest.mark.parametrize(
    ("side", "quantity", "message"),
    [
        ("buy", "1E+24", "Insufficient cash"),
        ("sell", "1E+24", "Insufficient shares"),
        ("buy", "1E+30", "Insufficient cash"),
        ("sell", "1E+30", "Insufficient shares"),
    ],
)
def test_oversize_quantity_is_rejected_before_decimal_arithmetic(db_path, side, quantity, message):
    trade("AAPL", "buy", "5", "190.00")
    before = account()
    with pytest.raises(TradeRejected, match=f"^{message}$"):
        trade("AAPL", side, quantity, "190.00")
    assert account() == before


def test_quantity_one_step_above_the_cap_is_rejected_even_with_cash(db_path):
    set_cash("1000000000000")
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient cash$"):
        trade("AAPL", "buy", "1000000000.0001", "0.01")
    assert account() == before

    trade("AAPL", "buy", "1000000000", "0.01")
    assert positions() == [("AAPL", 1000000000.0, 0.01)]
    assert cash() == 999990000000.0

    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        trade("AAPL", "sell", "1000000000.0001", "0.01")
    assert account() == before

    trade("AAPL", "sell", "1000000000", "0.01")
    assert positions() == []
    assert cash() == 1000000000000.0


def test_trade_arithmetic_at_the_cap_stays_inside_the_decimal_context(db_path):
    before = account()
    # 1e9 × $1,000,000.00 needs 18 digits at cent resolution: no InvalidOperation, a rejection
    with pytest.raises(TradeRejected, match="^Insufficient cash$"):
        trade("AAPL", "buy", "1000000000", "1000000.00")
    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        trade("AAPL", "sell", "1000000000", "1000000.00")
    assert account() == before


# --- the fill comes from the price cache (Portfolio) ---


async def test_fill_is_the_cent_rounded_price_the_stream_shows(priced):
    source, cache = priced
    cache.update("AAPL", 190.126, 190.0)
    event = format_prices_event(cache.get_all())
    shown = next(p for p in json.loads(event[len("data: ") :])["prices"] if p["ticker"] == "AAPL")

    result = await Portfolio(cache, source).trade("AAPL", "buy", Decimal(1))

    assert result.price == Decimal("190.13")
    assert float(result.price) == shown["price"]
    assert trades() == [("AAPL", "buy", 1.0, 190.13)]
    assert cash() == 9809.87


async def test_a_price_that_rounds_to_zero_is_rejected(priced):
    source, cache = priced
    cache.update("AAPL", 0.004, 190.0)
    before = account()
    with pytest.raises(TradeRejected, match="^No price available for AAPL$"):
        await Portfolio(cache, source).trade("AAPL", "buy", Decimal(1))
    assert account() == before


async def test_a_ticker_with_no_cached_price_is_rejected(priced):
    source, cache = priced
    cache.remove("AAPL")
    before = account()
    with pytest.raises(TradeRejected, match="^No price available for AAPL$"):
        await Portfolio(cache, source).trade("AAPL", "buy", Decimal(1))
    assert account() == before


async def test_portfolio_rejection_for_insufficient_cash_changes_nothing(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    set_cash("189.99")
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient cash$"):
        await Portfolio(cache, source).trade("AAPL", "buy", Decimal(1))
    assert account() == before


async def test_portfolio_rejects_an_oversize_quantity_and_stays_usable(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)
    before = account()
    with pytest.raises(TradeRejected, match="^Insufficient cash$"):
        await portfolio.trade("AAPL", "buy", Decimal("1E+24"))
    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        await portfolio.trade("AAPL", "sell", Decimal("1E+30"))
    assert account() == before

    # The asyncio lock and the BEGIN IMMEDIATE transaction were released
    result = await portfolio.trade("AAPL", "buy", Decimal(1))
    assert result.price == Decimal("190.00")
