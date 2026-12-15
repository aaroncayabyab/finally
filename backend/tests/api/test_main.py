"""App wiring: error format, static frontend, background tasks."""

import asyncio

import httpx
import pytest

import app.main as main
from app.database import get_history, record_snapshot
from app.main import app, lifespan, run_periodically


async def test_unknown_api_path_is_404_json(client):
    resp = await client.get("/api/nope")
    assert resp.status_code == 404 and resp.json() == {"detail": "Not Found"}


async def test_wrong_method_is_405_json(client):
    resp = await client.put("/api/portfolio")
    assert resp.status_code == 405 and isinstance(resp.json()["detail"], str)


async def test_unhandled_error_is_500_json(client, monkeypatch):
    def boom(_cache):
        raise RuntimeError("secret internals")

    monkeypatch.setattr("app.api.portfolio.portfolio_view", boom)
    resp = await client.get("/api/portfolio")
    assert resp.status_code == 500 and resp.json() == {"detail": "Internal server error"}


async def test_chat_route_is_mounted():
    assert "/api/chat" in app.openapi()["paths"]


@pytest.fixture
def static_dir(tmp_path, monkeypatch):
    root = tmp_path / "static"
    (root / "_next" / "static").mkdir(parents=True)
    (root / "index.html").write_text("<html>home</html>")
    (root / "about.html").write_text("<html>about</html>")
    (root / "_next" / "static" / "app.js").write_text("console.log(1)")
    (tmp_path / "secret.txt").write_text("nope")
    monkeypatch.setattr(main, "STATIC_DIR", root)
    return root


async def test_static_index_assets_and_fallback(client, static_dir):
    root = await client.get("/")
    assert root.status_code == 200 and root.text == "<html>home</html>"
    assert root.headers["content-type"].startswith("text/html")
    js = await client.get("/_next/static/app.js")
    assert js.status_code == 200 and js.text == "console.log(1)"
    assert (await client.get("/about")).text == "<html>about</html>"
    assert (await client.get("/some/client/route")).text == "<html>home</html>"


async def test_static_never_shadows_api(client, static_dir):
    assert (await client.get("/api/health")).json() == {"status": "ok"}
    resp = await client.get("/api/missing")
    assert resp.status_code == 404 and resp.json() == {"detail": "Not Found"}


async def test_static_blocks_path_traversal(client, static_dir):
    resp = await client.get("/..%2Fsecret.txt")
    assert "nope" not in resp.text


async def test_no_frontend_build_is_404(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main, "STATIC_DIR", tmp_path / "missing")
    resp = await client.get("/")
    assert resp.status_code == 404 and resp.json() == {"detail": "Frontend not built"}


async def test_run_periodically_survives_errors():
    calls = []

    def job():
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("first run fails")

    task = asyncio.create_task(run_periodically("test", 0.01, job, 0))
    await asyncio.sleep(0.1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert len(calls) >= 3


async def test_lifespan_snapshots_and_cleans_up(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    monkeypatch.setattr(main, "SNAPSHOT_INTERVAL", 0.05)
    cleaned = []
    monkeypatch.setattr(main, "cleanup_snapshots", lambda: cleaned.append(1) or 0)
    async with lifespan(app):
        await asyncio.sleep(0.2)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            resp = await c.post(
                "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 1, "side": "buy"}
            )
            assert resp.status_code == 200
    assert cleaned == [1]  # ran once at startup
    snaps = get_history()
    assert len(snaps) >= 3
    assert all(s["total_value"] == pytest.approx(10000.0, abs=50) for s in snaps)


async def test_shutdown_cancels_background_tasks(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    monkeypatch.setattr(main, "SNAPSHOT_INTERVAL", 0.02)
    async with lifespan(app):
        await asyncio.sleep(0.05)
    count = len(get_history())
    await asyncio.sleep(0.1)
    assert len(get_history()) == count
    record_snapshot(1.0)  # the database is still usable
