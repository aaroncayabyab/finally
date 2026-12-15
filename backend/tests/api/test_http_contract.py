# backend/tests/api/test_http_contract.py
"""The HTTP contract shared by every route: one {"detail": str} error format (PLAN.md §8)."""

import pytest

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

    after = await client.get("/api/health")
    assert after.status_code == 200
    assert after.json() == {"status": "ok"}
