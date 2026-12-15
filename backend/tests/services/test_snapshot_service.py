# backend/tests/services/test_snapshot_service.py
"""Portfolio snapshots written through the Portfolio service (PLAN.md §7, SNAP-01, SNAP-02).

A snapshot is written in the same transaction as every successful trade, and on demand by
the 60-second recorder. Neither writes anything while a held ticker has no usable price: a
partial total would draw a false drop on the P&L chart. Cleanup (SNAP-04) deletes exactly
the rows keep_ids drops, from portfolio_snapshots only.
"""

from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.database import DEFAULT_USER, connect, transaction
from app.errors import TradeRejected
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers
from app.services.snapshots import DAY, SnapshotRow, keep_ids, parse_epoch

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


# --- SNAP-04: cleanup thins old snapshots by tier ---

NOW = parse_epoch("2026-12-11T12:00:00Z")


def iso_at(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def insert_snapshot_rows(epochs: list[float]) -> list[SnapshotRow]:
    """One snapshot per epoch, inserted directly; returns the stored rows."""
    with transaction() as conn:
        conn.executemany(
            "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) VALUES (?, ?, ?)",
            [(DEFAULT_USER, 10000.0 + i, iso_at(e)) for i, e in enumerate(epochs)],
        )
    return stored_rows()


def stored_rows() -> list[SnapshotRow]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT id, recorded_at, total_value FROM portfolio_snapshots ORDER BY id"
        ).fetchall()
    return [SnapshotRow(r["id"], r["recorded_at"], r["total_value"]) for r in rows]


def other_tables() -> dict[str, list[tuple]]:
    """Every row of every table except portfolio_snapshots."""
    tables = ("users_profile", "watchlist", "positions", "trades", "chat_messages")
    with connect() as conn:
        return {
            t: [tuple(r) for r in conn.execute(f"SELECT * FROM {t} ORDER BY rowid")] for t in tables
        }


async def test_cleanup_deletes_exactly_what_keep_ids_drops(priced):
    source, cache = priced
    portfolio = Portfolio(cache, source)
    # Every 7 minutes for 60 days, plus a few seconds of jitter so slots hold uneven counts.
    epochs = [NOW - 60 * DAY + 420 * i + (i * 37) % 11 for i in range(60 * DAY // 420)]
    rows = insert_snapshot_rows(epochs)
    expected = keep_ids(rows, NOW)
    assert 0 < len(expected) < len(rows)

    deleted = await portfolio.cleanup_snapshots(now=NOW)

    remaining = {row.id for row in stored_rows()}
    assert remaining == expected
    assert deleted == len(rows) - len(expected)
    assert rows[0].id in remaining and rows[-1].id in remaining  # first and latest
    day_old = [row.id for row in rows if NOW - row.epoch < DAY]
    assert day_old and set(day_old) <= remaining  # under a day: every snapshot


async def test_a_second_cleanup_deletes_nothing(priced):
    source, cache = priced
    portfolio = Portfolio(cache, source)
    insert_snapshot_rows([NOW - 40 * DAY + 300 * i for i in range(40 * DAY // 300)])
    assert await portfolio.cleanup_snapshots(now=NOW) > 0
    after_first = stored_rows()

    assert await portfolio.cleanup_snapshots(now=NOW) == 0
    assert stored_rows() == after_first


async def test_cleanup_never_touches_other_tables(priced):
    source, cache = priced
    cache.update("AAPL", 190.0, 190.0)
    portfolio = Portfolio(cache, source)
    await portfolio.trade("AAPL", "buy", Decimal(2))
    await portfolio.trade("AAPL", "sell", Decimal(1))
    with transaction() as conn:
        conn.execute(
            "INSERT INTO chat_messages (user_id, role, content, actions, created_at) "
            "VALUES (?, 'user', 'hello', NULL, ?)",
            (DEFAULT_USER, iso_at(NOW - 40 * DAY)),
        )
    insert_snapshot_rows([NOW - 40 * DAY + 60 * i for i in range(2000)])
    before = other_tables()

    assert await portfolio.cleanup_snapshots(now=NOW) > 0

    assert other_tables() == before


async def test_cleanup_on_an_empty_table_deletes_nothing(priced):
    source, cache = priced
    assert await Portfolio(cache, source).cleanup_snapshots(now=NOW) == 0
