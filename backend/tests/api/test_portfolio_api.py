"""Portfolio routes: status codes, PLAN §8 shapes and the error format."""

import pytest

from app.database import DEFAULT_WATCHLIST, connect, record_snapshot


async def test_get_portfolio(client):
    resp = await client.get("/api/portfolio")
    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }


async def test_buy_then_portfolio(client, source):
    resp = await client.post(
        "/api/portfolio/trade", json={"ticker": "aapl", "quantity": 10, "side": "buy"}
    )
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"ticker", "side", "quantity", "price", "executed_at", "cash_balance"}
    assert body["ticker"] == "AAPL" and body["price"] == 190.0 and body["cash_balance"] == 8100.0

    source.set_price("AAPL", 192.5)
    portfolio = (await client.get("/api/portfolio")).json()
    assert portfolio["total_value"] == 10025.0
    assert portfolio["positions"][0]["unrealized_pnl_percent"] == 1.32


async def test_sell_closes_position(client):
    await client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 2, "side": "buy"})
    resp = await client.post(
        "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 2, "side": "sell"}
    )
    assert resp.status_code == 200 and resp.json()["cash_balance"] == 10000.0
    assert (await client.get("/api/portfolio")).json()["positions"] == []


@pytest.mark.parametrize(
    ("body", "detail"),
    [
        ({"ticker": "NVDA", "quantity": 100, "side": "buy"}, "Insufficient cash"),
        ({"ticker": "AAPL", "quantity": 1, "side": "sell"}, "Insufficient shares"),
        ({"ticker": "ZZZZ", "quantity": 1, "side": "buy"}, "No price available for ZZZZ"),
    ],
)
async def test_rejected_trades_are_400(client, body, detail):
    resp = await client.post("/api/portfolio/trade", json=body)
    assert resp.status_code == 400
    assert resp.json() == {"detail": detail}


@pytest.mark.parametrize(
    "body",
    [
        {"ticker": "AAPL1", "quantity": 1, "side": "buy"},
        {"ticker": "AAPL", "quantity": 1, "side": "short"},
        {"ticker": "AAPL", "quantity": 0, "side": "buy"},
        {"ticker": "AAPL", "quantity": -3, "side": "buy"},
        {"ticker": "AAPL", "quantity": 0.00001, "side": "buy"},
        {"ticker": "AAPL", "quantity": "ten", "side": "buy"},
        {"ticker": "AAPL", "side": "buy"},
        {},
    ],
)
async def test_malformed_trades_are_422_with_string_detail(client, body):
    resp = await client.post("/api/portfolio/trade", json=body)
    assert resp.status_code == 422
    assert isinstance(resp.json()["detail"], str) and resp.json()["detail"]


async def test_invalid_json_is_422_with_string_detail(client):
    resp = await client.post(
        "/api/portfolio/trade", content=b"{not json", headers={"content-type": "application/json"}
    )
    assert resp.status_code == 422 and isinstance(resp.json()["detail"], str)


async def test_missing_field_names_the_field(client):
    resp = await client.post("/api/portfolio/trade", json={"ticker": "AAPL", "side": "buy"})
    assert "quantity" in resp.json()["detail"]


async def test_history(client):
    record_snapshot(10000.0, "2026-12-11T15:00:00Z")
    record_snapshot(10025.0, "2026-12-11T15:01:00Z")
    resp = await client.get("/api/portfolio/history")
    assert resp.status_code == 200
    assert resp.json() == {
        "snapshots": [
            {"total_value": 10000.0, "recorded_at": "2026-12-11T15:00:00Z"},
            {"total_value": 10025.0, "recorded_at": "2026-12-11T15:01:00Z"},
        ]
    }


async def test_history_is_capped_at_500(client):
    with connect() as conn:
        conn.executemany(
            "INSERT INTO portfolio_snapshots (total_value, recorded_at) VALUES (?, ?)",
            [
                (10000.0 + i, f"2026-12-{1 + i // 1440:02d}T{i % 1440 // 60:02d}:{i % 60:02d}:00Z")
                for i in range(1200)
            ],
        )
    snaps = (await client.get("/api/portfolio/history")).json()["snapshots"]
    assert 2 <= len(snaps) <= 500
    assert snaps[0]["total_value"] == 10000.0 and snaps[-1]["total_value"] == 11199.0


async def test_trade_adds_history_point(client):
    await client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 1, "side": "buy"})
    snaps = (await client.get("/api/portfolio/history")).json()["snapshots"]
    assert [s["total_value"] for s in snaps] == [10000.0]


async def test_reset(client, source):
    await client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 5, "side": "buy"})
    await client.delete("/api/watchlist/MSFT")
    await client.post("/api/watchlist", json={"ticker": "PYPL"})
    resp = await client.post("/api/portfolio/reset")
    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }
    tickers = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert sorted(tickers) == sorted(DEFAULT_WATCHLIST)
    assert source.get_tickers() == set(DEFAULT_WATCHLIST)
    history = (await client.get("/api/portfolio/history")).json()["snapshots"]
    assert [s["total_value"] for s in history] == [10000.0]
