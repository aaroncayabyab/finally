# backend/tests/api/test_portfolio_read.py
"""GET /api/portfolio over HTTP, and the post-commit priced-set sync (PLAN.md §6, §8)."""

import threading

import pytest

import app.services.pricing as pricing

PORTFOLIO = "/api/portfolio"
TRADE = "/api/portfolio/trade"


async def trade(client, ticker: str, quantity: float, side: str = "buy") -> dict[str, object]:
    resp = await client.post(TRADE, json={"ticker": ticker, "quantity": quantity, "side": side})
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture
async def aapl(frozen_cache):
    """AAPL frozen at exactly 190.00."""
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


# --- GET /api/portfolio ---


async def test_fresh_portfolio_is_all_cash(client):
    resp = await client.get(PORTFOLIO)
    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 10000.0,
        "total_value": 10000.0,
        "unrealized_pnl": 0.0,
        "positions": [],
    }


async def test_plan_example_over_http(client, aapl):
    await trade(client, "AAPL", 10)
    aapl.update("AAPL", 192.5, 190.0)
    resp = await client.get(PORTFOLIO)
    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 8100.0,
        "total_value": 10025.0,
        "unrealized_pnl": 25.0,
        "positions": [
            {
                "ticker": "AAPL",
                "quantity": 10.0,
                "avg_cost": 190.0,
                "current_price": 192.5,
                "market_value": 1925.0,
                "unrealized_pnl": 25.0,
                "unrealized_pnl_percent": 1.32,
            }
        ],
    }


async def test_multi_lot_pnl_matches_the_reported_average_cost(client, frozen_cache):
    # 100 @ $10.00 + 200 @ $10.01: stored average 10.00666..., reported 10.0067 (review WR-04).
    frozen_cache.update("AAPL", 10.0, 10.0)
    await trade(client, "AAPL", 100)
    frozen_cache.update("AAPL", 10.01, 10.0)
    await trade(client, "AAPL", 200)
    frozen_cache.update("AAPL", 10.0, 10.0)
    resp = await client.get(PORTFOLIO)
    assert resp.status_code == 200
    assert resp.json() == {
        "cash_balance": 6998.0,
        "total_value": 9998.0,
        "unrealized_pnl": -2.01,
        "positions": [
            {
                "ticker": "AAPL",
                "quantity": 300.0,
                "avg_cost": 10.0067,
                "current_price": 10.0,
                "market_value": 3000.0,
                "unrealized_pnl": -2.01,
                "unrealized_pnl_percent": -0.07,
            }
        ],
    }


async def test_held_ticker_without_a_price_is_null_not_zero(client, aapl):
    await trade(client, "AAPL", 10)
    aapl.remove("AAPL")
    body = (await client.get(PORTFOLIO)).json()
    assert body["cash_balance"] == 8100.0
    assert body["total_value"] is None
    assert body["unrealized_pnl"] is None
    position = body["positions"][0]
    assert position["quantity"] == 10.0
    assert position["avg_cost"] == 190.0
    assert position["current_price"] is None
    assert position["market_value"] is None
    assert position["unrealized_pnl"] is None
    assert position["unrealized_pnl_percent"] is None


async def test_current_price_is_the_cent_rounded_sse_price(client, frozen_cache):
    frozen_cache.update("AAPL", 190.126, 190.0)
    await trade(client, "AAPL", 1)
    position = (await client.get(PORTFOLIO)).json()["positions"][0]
    assert position["current_price"] == 190.13
    assert position["market_value"] == 190.13
    assert position["unrealized_pnl"] == 0.0


async def test_get_needs_no_origin_check(client):
    resp = await client.get(PORTFOLIO, headers={"Origin": "https://evil.example"})
    assert resp.status_code == 200


# --- priced-set sync ---


async def test_selling_a_watched_ticker_keeps_it_priced(client, running_app, aapl):
    await trade(client, "AAPL", 1)
    await trade(client, "AAPL", 1, side="sell")
    assert (await client.get(PORTFOLIO)).json()["positions"] == []
    assert "AAPL" in running_app.state.market_source.get_tickers()


@pytest.fixture
def thread_recorder(monkeypatch) -> list[threading.Thread]:
    """Replace pricing.priced_tickers with a wrapper that records the calling thread."""
    seen: list[threading.Thread] = []
    real = pricing.priced_tickers

    def recording() -> set[str]:
        seen.append(threading.current_thread())
        return real()

    monkeypatch.setattr(pricing, "priced_tickers", recording)
    return seen


async def test_sync_reads_the_database_on_a_worker_thread(running_app, thread_recorder):
    await pricing.sync_priced_tickers(running_app.state.market_source)
    assert thread_recorder, "priced_tickers was not called"
    assert all(t is not threading.main_thread() for t in thread_recorder)


async def test_portfolio_writes_sync_through_the_pricing_service(client, aapl, thread_recorder):
    await trade(client, "AAPL", 1)
    assert len(thread_recorder) == 1
    assert thread_recorder[0] is not threading.main_thread()
