"""The FastAPI app wiring: lifespan, health check, SSE route and the priced ticker set."""

import json

import httpx
import pytest

from app.database import DEFAULT_WATCHLIST, connect, utc_now_iso
from app.main import app, lifespan
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.pricing import priced_tickers, sync_priced_tickers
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
