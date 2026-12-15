# backend/tests/services/test_concurrency.py
"""Overlapping trades and a responsive event loop (FOUND-02, FOUND-03).

PLAN.md §8: the cash/share check, cash update, position update and trade insert happen in
one database transaction, "since manual and AI trades can overlap". These tests prove that
at the service layer (Portfolio, with its asyncio.Lock) and at the database layer alone
(20 threads, no lock), and that database work on a worker thread never stalls the loop or
the SSE price stream.
"""

import asyncio
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from itertools import pairwise

import pytest

import app.services.portfolio as portfolio_module
from app.database import DEFAULT_USER, connect, transaction
from app.errors import TradeRejected
from app.main import app, lifespan
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers
from app.services.trading import TradeResult, apply_trade
from tests.asgi import read_stream

NOW = "2026-12-11T15:30:00Z"


def set_cash(amount: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE users_profile SET cash_balance = ? WHERE id = ?",
            (float(Decimal(amount)), DEFAULT_USER),
        )


def account() -> tuple[float, int, list[tuple]]:
    """(cash, number of trade rows, open positions as (ticker, quantity, avg_cost))."""
    with connect() as conn:
        cash = conn.execute("SELECT cash_balance FROM users_profile").fetchone()[0]
        trades = conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0]
        rows = conn.execute("SELECT ticker, quantity, avg_cost FROM positions").fetchall()
    return cash, trades, [tuple(r) for r in rows]


def buy_in_thread(barrier: threading.Barrier, fill: Decimal) -> TradeResult:
    """A 1-share AAPL buy in its own transaction, released together with the other threads."""
    barrier.wait()
    with transaction() as conn:
        return apply_trade(conn, "AAPL", "buy", Decimal(1), fill, NOW)


def run_threads(fills: list[Decimal]) -> list[TradeResult | BaseException]:
    """Run one buy per fill on its own thread, all at once; return results and exceptions."""
    barrier = threading.Barrier(len(fills))
    with ThreadPoolExecutor(max_workers=len(fills)) as pool:
        futures = [pool.submit(buy_in_thread, barrier, fill) for fill in fills]
        return [f.exception() or f.result() for f in futures]


# --- FOUND-02: overlapping trades apply one at a time ---


async def test_overlapping_portfolio_buys_never_overdraw_cash(db_path):
    source = SimulatorDataSource(PriceCache(), update_interval=10, seed=1)
    await source.start(priced_tickers())
    source.cache.update("AAPL", 190.0, 190.0)
    set_cash("1000.00")
    portfolio = Portfolio(source.cache, source)

    results = await asyncio.gather(
        *(portfolio.trade("AAPL", "buy", Decimal(1)) for _ in range(20)),
        return_exceptions=True,
    )
    await source.stop()

    filled = [r for r in results if isinstance(r, TradeResult)]
    rejected = [r for r in results if isinstance(r, TradeRejected)]
    assert len(filled) == 5
    assert len(rejected) == 15
    assert all(str(r) == "Insufficient cash" for r in rejected)
    assert account() == (50.0, 5, [("AAPL", 5.0, 190.0)])


def test_begin_immediate_alone_serializes_overlapping_buys(db_path):
    """20 threads, each with its own transaction() and no asyncio lock: exactly 5 fit.

    BEGIN IMMEDIATE takes the write lock before the cash check, so no two checks can see
    the same balance. A deferred or legacy-isolation transaction would not: RESEARCH
    measured 20 successes and $810 cash with the legacy connect() helper.
    """
    set_cash("1000.00")

    results = run_threads([Decimal("190.00")] * 20)

    filled = [r for r in results if isinstance(r, TradeResult)]
    others = [r for r in results if not isinstance(r, TradeResult)]
    assert len(filled) == 5
    assert len(others) == 15
    assert all(isinstance(r, TradeRejected) and str(r) == "Insufficient cash" for r in others)
    cash, trade_rows, positions = account()
    assert cash == 50.0 and cash >= 0
    assert trade_rows == len(filled)
    assert positions == [("AAPL", 5.0, 190.0)]


def test_concurrent_buys_compute_the_average_from_committed_state(db_path):
    """avg_cost is read inside the transaction, so no buy is lost whatever the order."""
    results = run_threads([Decimal(100 + i) for i in range(10)])

    assert all(isinstance(r, TradeResult) for r in results)
    cash, trade_rows, positions = account()
    assert trade_rows == 10
    assert cash == 10000.0 - 1045.0
    [(ticker, quantity, avg_cost)] = positions
    assert (ticker, quantity) == ("AAPL", 10.0)
    assert avg_cost == pytest.approx(104.5, abs=1e-9)  # float storage of a repeating Decimal


# --- FOUND-03: database work never blocks the event loop ---


@pytest.fixture
async def running_app(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app


async def test_slow_database_work_does_not_stall_the_loop_or_the_stream(running_app, monkeypatch):
    original = portfolio_module._trade_unit
    started = threading.Event()

    def slow_unit(*args, **kwargs):
        started.set()
        time.sleep(1.0)  # a slow disk; blocks only this worker thread
        return original(*args, **kwargs)

    monkeypatch.setattr(portfolio_module, "_trade_unit", slow_unit)
    loop = asyncio.get_running_loop()
    trade = asyncio.create_task(running_app.state.portfolio.trade("AAPL", "buy", Decimal(1)))
    samples: list[float] = []

    async def probe() -> None:
        while not trade.done():
            samples.append(loop.time())
            await asyncio.sleep(0.01)

    prober = asyncio.create_task(probe())
    status, _, chunks = await read_stream(running_app, "/api/stream/prices", 3, timeout=3.0)

    assert started.is_set()
    assert not trade.done()  # the stream delivered while the unit of work was still running
    assert status == 200
    assert chunks[0].startswith("retry:")
    assert all(c.startswith("data: ") for c in chunks[1:3])

    result = await trade
    await prober
    assert result.ticker == "AAPL" and result.quantity == Decimal(1)
    assert account()[1] == 1
    gaps = [b - a for a, b in pairwise(samples)]
    assert len(samples) > 50  # sampled throughout the ~1 s unit of work
    assert max(gaps) < 0.2  # inline database work would show a gap of about 1.0 s
