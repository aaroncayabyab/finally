# backend/tests/api/test_http_contract.py
"""The HTTP contract shared by every route: one {"detail": str} error format (PLAN.md §8),
same-origin static serving of the frontend build (locked Open Decision 7), and the
anti-framing headers on every response (ASVS V14.4)."""

import logging

import httpx
import pytest

import app.main as app_main
from app.api.headers import SECURITY_HEADERS
from app.main import create_app
from tests.asgi import read_stream

TRADE = "/api/portfolio/trade"
HTML = {"Accept": "text/html"}


def assert_json_detail(resp, status: int) -> str:
    """The response is JSON {"detail": <str>} with the given status; return the detail."""
    assert resp.status_code == status
    assert resp.headers["content-type"].startswith("application/json")
    body = resp.json()
    assert list(body) == ["detail"]
    assert isinstance(body["detail"], str)
    return body["detail"]


EXPECTED_HEADERS = {
    "x-frame-options": "DENY",
    "content-security-policy": "frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
}


def assert_security_headers(headers) -> None:
    """Each anti-framing, nosniff and referrer header has its exact value."""
    for name, value in EXPECTED_HEADERS.items():
        assert headers[name] == value, name


# --- health and unknown paths ---


async def test_health_is_ok(client):
    resp = await client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


async def test_unknown_api_path_is_json_404_even_for_html_clients(client):
    resp = await client.get("/api/nope", headers=HTML)
    assert assert_json_detail(resp, 404) == "Not Found"


@pytest.mark.parametrize(("method", "path"), [("POST", "/api/nope"), ("DELETE", "/api/x/y")])
async def test_unknown_api_path_is_json_404_for_every_method(client, method, path):
    resp = await client.request(method, path)
    assert assert_json_detail(resp, 404) == "Not Found"


async def test_wrong_method_on_a_known_path_is_json_404(client):
    resp = await client.get(TRADE, headers=HTML)
    assert assert_json_detail(resp, 404) == "Not Found"


# --- validation errors flattened to one string ---


async def test_empty_body_is_required(client):
    resp = await client.post(TRADE)
    assert assert_json_detail(resp, 422) == "Request body is required"


async def test_malformed_json_body(client):
    resp = await client.post(
        TRADE, content=b"not json", headers={"Content-Type": "application/json"}
    )
    assert assert_json_detail(resp, 422) == "Request body is not valid JSON"


async def test_several_errors_are_joined_in_field_order(client):
    resp = await client.post(TRADE, json={"ticker": "a1", "side": "hold", "quantity": 0})
    detail = assert_json_detail(resp, 422)
    parts = detail.split("; ")
    assert [p.split(":", 1)[0] for p in parts] == ["ticker", "side", "quantity"]
    assert "Value error, " not in detail
    assert parts[0] == "ticker: Invalid ticker: 'a1'"


async def test_non_ascii_ticker_detail_is_a_string(client):
    resp = await client.post(TRADE, json={"ticker": "ÄAPL", "side": "buy", "quantity": 1})
    detail = assert_json_detail(resp, 422)
    assert detail.startswith("ticker: ")


# --- unexpected errors ---


async def test_unexpected_error_is_a_generic_500(running_app, client, monkeypatch):
    async def boom(*args, **kwargs):
        raise RuntimeError("boom-secret")

    monkeypatch.setattr(running_app.state.portfolio, "trade", boom)
    resp = await client.post(TRADE, json={"ticker": "AAPL", "side": "buy", "quantity": 1})
    assert assert_json_detail(resp, 500) == "Internal server error"
    assert "boom-secret" not in resp.text
    assert "Traceback" not in resp.text
    assert_security_headers(resp.headers)  # sent outside the middleware, so set by the handler

    after = await client.get("/api/health")
    assert after.status_code == 200
    assert after.json() == {"status": "ok"}


# --- static frontend serving (FOUND-05) ---


@pytest.fixture
def static_dir(tmp_path):
    """A minimal frontend export next to a file that must never be served."""
    directory = tmp_path / "static"
    directory.mkdir()
    (directory / "index.html").write_text("<!doctype html><title>FinAlly</title>")
    (directory / "404.html").write_text("<!doctype html><title>Not found</title>")
    (tmp_path / "secret.txt").write_text("[project] TOP-SECRET")
    return directory


def static_client(app) -> httpx.AsyncClient:
    """Static files and health need no lifespan."""
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def test_frontend_is_served_at_the_root(static_dir):
    async with static_client(create_app(static_dir=static_dir)) as c:
        resp = await c.get("/", headers=HTML)
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/html")
    assert "FinAlly" in resp.text


async def test_api_routes_win_over_the_frontend(static_dir):
    async with static_client(create_app(static_dir=static_dir)) as c:
        health = await c.get("/api/health", headers=HTML)
        unknown = await c.get("/api/nope", headers=HTML)
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert assert_json_detail(unknown, 404) == "Not Found"


async def test_unknown_page_gets_the_html_fallback(static_dir):
    async with static_client(create_app(static_dir=static_dir)) as c:
        resp = await c.get("/some/page", headers=HTML)
    assert resp.headers["content-type"].startswith("text/html")


@pytest.mark.parametrize(
    "path", ["/..%2fsecret.txt", "/..%2f..%2fpyproject.toml", "/%2e%2e/secret.txt"]
)
async def test_path_traversal_never_leaves_the_build(static_dir, path):
    async with static_client(create_app(static_dir=static_dir)) as c:
        resp = await c.get(path, headers=HTML)
    assert "[project]" not in resp.text
    assert "TOP-SECRET" not in resp.text


async def test_without_index_the_app_serves_the_api_only(tmp_path):
    async with static_client(create_app(static_dir=tmp_path)) as c:
        root = await c.get("/", headers=HTML)
        health = await c.get("/api/health")
    assert assert_json_detail(root, 404) == "Not Found"
    assert health.status_code == 200


async def test_missing_configured_static_dir_does_not_raise(tmp_path, monkeypatch):
    monkeypatch.setenv("FINALLY_STATIC_DIR", str(tmp_path / "missing"))
    async with static_client(create_app()) as c:
        root = await c.get("/", headers=HTML)
    assert assert_json_detail(root, 404) == "Not Found"


def test_frontend_choice_is_logged(tmp_path, static_dir, caplog):
    caplog.set_level(logging.INFO, logger="app.main")
    create_app(static_dir=tmp_path / "missing")
    create_app(static_dir=static_dir)
    messages = [r.getMessage() for r in caplog.records if r.name == "app.main"]
    assert any(m.startswith("No frontend build") for m in messages)
    assert any(m.startswith("Serving frontend from") for m in messages)


# --- app logs reach stderr under uvicorn (RESEARCH Pitfall 9) ---


def test_app_logger_has_one_info_handler(tmp_path):
    create_app(static_dir=tmp_path)
    logger = logging.getLogger("app")
    assert len(logger.handlers) == 1
    assert isinstance(logger.handlers[0], logging.StreamHandler)
    assert logger.level == logging.INFO
    assert logger.propagate  # pytest's caplog still captures

    app_main.configure_logging()
    assert len(logger.handlers) == 1


# --- security headers on every response (ASVS V14.4) ---


def test_security_headers_constant_matches_the_contract():
    assert {name.lower(): value for name, value in SECURITY_HEADERS} == EXPECTED_HEADERS


async def test_security_headers_on_every_response(static_dir):
    async with static_client(create_app(static_dir=static_dir)) as c:
        page = await c.get("/", headers=HTML)
        health = await c.get("/api/health")
        missing = await c.get("/api/nope")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    assert health.status_code == 200
    assert_json_detail(missing, 404)
    for resp in (page, health, missing):
        assert_security_headers(resp.headers)


async def test_security_headers_on_the_price_stream(running_app):
    status, headers, chunks = await read_stream(running_app, "/api/stream/prices", 2)
    assert status == 200
    assert headers["content-type"].startswith("text/event-stream")
    assert_security_headers(headers)
    assert any(chunk.startswith("data:") for chunk in chunks)
