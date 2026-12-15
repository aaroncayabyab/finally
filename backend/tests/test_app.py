"""The FastAPI app wiring: lifespan, health check, SSE route and the priced ticker set."""

import asyncio
import gc
import json
import logging
import time
from datetime import UTC, datetime

import httpx
import pytest

import app.main as main_module
from app.database import DEFAULT_WATCHLIST, connect, utc_now_iso
from app.main import app, lifespan
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.pricing import priced_tickers, sync_priced_tickers
from app.services.snapshots import DAY
from tests.asgi import read_stream


@pytest.fixture
async def running_app(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app


async def test_startup_prices_the_default_watchlist(running_app):
    source = running_app.state.market_source
    assert isinstance(source, SimulatorDataSource)
    assert source.is_running
    assert source.get_tickers() == set(DEFAULT_WATCHLIST)
    assert set(running_app.state.price_cache.get_all()) == set(DEFAULT_WATCHLIST)


async def test_shutdown_stops_the_source(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        source = app.state.market_source
    assert not source.is_running


async def test_health(running_app):
    transport = httpx.ASGITransport(app=running_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


async def test_price_stream_end_to_end(running_app):
    status, headers, chunks = await read_stream(running_app, "/api/stream/prices", 3)
    assert status == 200
    assert headers["content-type"].startswith("text/event-stream")
    first, second = (json.loads(c[len("data: ") :])["prices"] for c in chunks[1:3])
    assert [p["ticker"] for p in first] == sorted(DEFAULT_WATCHLIST)
    assert first != second  # the second event is the next simulator tick


async def test_startup_also_prices_held_tickers(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    with connect() as conn:
        conn.execute(
            "INSERT INTO positions (ticker, quantity, avg_cost, updated_at) VALUES (?, ?, ?, ?)",
            ("PYPL", 2, 70.0, utc_now_iso()),
        )
    async with lifespan(app):
        assert "PYPL" in app.state.market_source.get_tickers()
        assert app.state.price_cache.get_price("PYPL") is not None


async def test_sync_keeps_held_tickers_and_drops_the_rest(db_path):
    source = SimulatorDataSource(PriceCache(), update_interval=10, seed=1)
    await source.start(priced_tickers())
    with connect() as conn:
        conn.execute("DELETE FROM watchlist WHERE ticker IN ('AAPL', 'TSLA')")
        conn.execute(
            "INSERT INTO positions (ticker, quantity, avg_cost, updated_at) VALUES (?, ?, ?, ?)",
            ("TSLA", 1, 250.0, utc_now_iso()),
        )
    await sync_priced_tickers(source)
    assert "AAPL" not in source.get_tickers() and source.cache.get("AAPL") is None
    assert "TSLA" in source.get_tickers()  # removed from the watchlist but still held
    await source.stop()


async def test_buy_then_sell_round_trip_over_http(running_app):
    source = running_app.state.market_source
    await source.stop()  # freeze prices; stopping again at shutdown is safe
    running_app.state.price_cache.update("AAPL", 190.126, 190.0)
    transport = httpx.ASGITransport(app=running_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        buy = await client.post(
            "/api/portfolio/trade", json={"ticker": "AAPL", "side": "buy", "quantity": 10}
        )
        assert buy.status_code == 200
        body = buy.json()
        assert body["ticker"] == "AAPL"
        assert body["side"] == "buy"
        assert body["quantity"] == 10.0
        assert body["price"] == 190.13  # the cent-rounded price SSE shows
        assert body["cash_balance"] == 8098.7
        assert body["executed_at"].endswith("Z")
        with connect() as conn:
            position = conn.execute(
                "SELECT quantity, avg_cost FROM positions WHERE ticker = 'AAPL'"
            ).fetchall()
            trades = conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0]
            cash = conn.execute("SELECT cash_balance FROM users_profile").fetchone()[0]
        assert [tuple(r) for r in position] == [(10.0, 190.13)]
        assert trades == 1
        assert cash == 8098.7

        sell = await client.post(
            "/api/portfolio/trade", json={"ticker": "AAPL", "side": "sell", "quantity": 10}
        )
        assert sell.status_code == 200
        assert sell.json()["cash_balance"] == 10000.0
        with connect() as conn:
            positions = conn.execute("SELECT COUNT(*) FROM positions").fetchone()[0]
            trades = conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0]
        assert positions == 0
        assert trades == 2
    assert "AAPL" in source.get_tickers()  # still watched, so still priced


# --- background tasks owned by the lifespan (PLAN.md §7) ---


def snapshot_stamps() -> list[str]:
    with connect() as conn:
        rows = conn.execute("SELECT recorded_at FROM portfolio_snapshots ORDER BY id").fetchall()
    return [r[0] for r in rows]


async def wait_for(condition, timeout: float = 2.0) -> bool:
    """Poll condition() on the loop until it holds or the timeout passes."""
    deadline = asyncio.get_running_loop().time() + timeout
    while not condition():
        if asyncio.get_running_loop().time() > deadline:
            return False
        await asyncio.sleep(0.01)
    return True


async def test_snapshots_are_recorded_every_interval(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    monkeypatch.setattr(main_module, "SNAPSHOT_SECONDS", 0.05)
    async with lifespan(app):
        await asyncio.sleep(0.3)
        stamps = snapshot_stamps()
    assert len(stamps) >= 2


async def test_cleanup_runs_at_startup(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    start = (time.time() - 3 * DAY) // 600 * 600  # a 10-minute slot boundary, 3 days ago
    stamps = [
        datetime.fromtimestamp(start + 60 * i, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        for i in range(120)  # one per minute for two hours: 12 slots of 10 minutes
    ]
    with connect() as conn:
        conn.executemany(
            "INSERT INTO portfolio_snapshots (total_value, recorded_at) VALUES (10000.0, ?)",
            [(s,) for s in stamps],
        )

    async with lifespan(app):
        assert await wait_for(lambda: len(snapshot_stamps()) < len(stamps))
        remaining = snapshot_stamps()

    # The last row of each 10-minute slot, plus the very first snapshot.
    assert remaining == [stamps[0]] + stamps[9::10]


async def test_shutdown_stops_background_tasks_before_the_source(db_path, monkeypatch, caplog):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    monkeypatch.setattr(main_module, "SNAPSHOT_SECONDS", 0.01)
    seen_at_stop: list[bool] = []
    original_stop = SimulatorDataSource.stop

    async def stop(self) -> None:
        seen_at_stop.append(all(t.done() for t in app.state.background_tasks))
        await original_stop(self)

    monkeypatch.setattr(SimulatorDataSource, "stop", stop)
    with caplog.at_level(logging.ERROR, logger="asyncio"):
        async with lifespan(app):
            tasks = list(app.state.background_tasks)
            assert len(tasks) == 2
            assert not any(t.done() for t in tasks)
            await asyncio.sleep(0.05)
        gc.collect()
        await asyncio.sleep(0)

    assert all(t.done() for t in tasks)
    assert seen_at_stop and all(seen_at_stop)
    assert not [r for r in caplog.records if r.name == "asyncio" and r.levelno >= logging.ERROR]
