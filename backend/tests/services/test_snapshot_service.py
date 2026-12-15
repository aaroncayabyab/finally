# backend/tests/services/test_snapshot_service.py
"""Portfolio snapshots written through the Portfolio service (PLAN.md §7, SNAP-01, SNAP-02).

A snapshot is written in the same transaction as every successful trade, and on demand by
the 60-second recorder. Neither writes anything while a held ticker has no usable price: a
partial total would draw a false drop on the P&L chart.
"""

from decimal import Decimal

import pytest

from app.database import DEFAULT_USER, connect
from app.errors import TradeRejected
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers

# --- helpers ---


def snapshots() -> list[tuple[int, float, str]]:
    """(id, total_value, recorded_at) for every snapshot, oldest id first."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, total_value, recorded_at FROM portfolio_snapshots "
            "WHERE user_id = ? ORDER BY id",
            (DEFAULT_USER,),
        ).fetchall()
    return [tuple(r) for r in rows]


@pytest.fixture
async def priced(db_path):
    """A started simulator that will not tick during the test, and its cache."""
    source = SimulatorDataSource(PriceCache(), update_interval=10, seed=1)
    await source.start(priced_tickers())
    yield source, source.cache
    await source.stop()


# --- SNAP-01: a snapshot after every trade ---


async def test_a_buy_records_one_snapshot_at_its_execution_time(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)

    result = await portfolio.trade("AAPL", "buy", Decimal(10))

    [(_, total_value, recorded_at)] = snapshots()
    assert total_value == 10000.0  # 8100 cash + 10 x 190.00
    assert recorded_at == result.executed_at


async def test_a_rejected_trade_records_no_snapshot(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)

    with pytest.raises(TradeRejected, match="^Insufficient shares$"):
        await portfolio.trade("AAPL", "sell", Decimal(1))

    assert snapshots() == []


async def test_record_snapshot_on_a_fresh_account_records_the_cash(priced):
    source, cache = priced
    portfolio = Portfolio(cache, source)

    assert await portfolio.record_snapshot() is True

    [(_, total_value, recorded_at)] = snapshots()
    assert total_value == 10000.0
    assert recorded_at.endswith("Z")


async def test_snapshot_ids_increase_with_recorded_at(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)

    await portfolio.trade("AAPL", "buy", Decimal(1))
    await portfolio.record_snapshot()
    await portfolio.trade("AAPL", "buy", Decimal(1))

    rows = snapshots()
    assert len(rows) == 3
    stamps = [recorded_at for _, _, recorded_at in rows]
    assert stamps == sorted(stamps)


# --- SNAP-02: no snapshot while a holding is unpriced ---


async def test_an_unpriced_holding_skips_the_snapshot_until_it_is_priced(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    cache.update("MSFT", 400.0, 400.0)
    portfolio = Portfolio(cache, source)
    await portfolio.trade("AAPL", "buy", Decimal(1))
    assert len(snapshots()) == 1

    cache.remove("AAPL")
    assert await portfolio.record_snapshot() is False
    assert len(snapshots()) == 1

    result = await portfolio.trade("MSFT", "buy", Decimal(1))  # the trade itself still fills
    assert result.price == Decimal("400.00")
    assert len(snapshots()) == 1

    cache.update("AAPL", 191.0, 190.0)
    assert await portfolio.record_snapshot() is True
    rows = snapshots()
    assert len(rows) == 2
    assert rows[-1][1] == 10000.0 - 190.0 - 400.0 + 191.0 + 400.0


async def test_a_held_price_that_rounds_to_zero_counts_as_unpriced(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)
    await portfolio.trade("AAPL", "buy", Decimal(1))

    cache.update("AAPL", 0.004, 190.0)

    assert await portfolio.record_snapshot() is False
    assert len(snapshots()) == 1


async def test_snapshot_total_matches_the_portfolio_total(priced):
    source, cache = priced
    cache.update("AAPL", 190.126, 190.0)
    cache.update("MSFT", 400.0049, 400.0)
    portfolio = Portfolio(cache, source)
    await portfolio.trade("AAPL", "buy", Decimal("3.3333"))
    await portfolio.trade("MSFT", "buy", Decimal("1.5"))
    cache.update("AAPL", 191.555, 190.0)
    cache.update("MSFT", 399.999, 400.0)

    assert await portfolio.record_snapshot() is True

    view = await portfolio.get_portfolio()
    assert view.total_value is not None
    assert snapshots()[-1][1] == view.total_value
