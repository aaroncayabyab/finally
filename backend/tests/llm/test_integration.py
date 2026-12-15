"""Chat end to end in mock mode, with the real database, services and simulator."""

import httpx
import pytest
from fastapi import FastAPI

from app.database import get_cash, get_positions, get_watchlist_tickers
from app.llm.router import router
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.pricing import priced_tickers


@pytest.fixture
async def client(db_path, monkeypatch):
    monkeypatch.setenv("LLM_MOCK", "true")
    cache = PriceCache()
    source = SimulatorDataSource(cache)
    await source.start(priced_tickers())
    app = FastAPI()
    app.include_router(router)
    app.state.price_cache = cache
    app.state.market_source = source
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            yield c
    finally:
        await source.stop()


async def _say(client, text):
    resp = await client.post("/api/chat", json={"message": text})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def test_mock_conversation(client):
    assert (await client.get("/api/chat")).json() == {"messages": []}

    sell = await _say(client, "sell my apple")
    trade = sell["actions"]["trades"][0]
    assert trade["status"] == "failed" and trade["price"] is None
    assert "insufficient" in trade["error"].lower()

    buy = await _say(client, "buy apple")
    trade = buy["actions"]["trades"][0]
    assert trade["status"] == "executed" and trade["price"] > 0
    assert [p["ticker"] for p in get_positions()] == ["AAPL"]
    assert get_cash() == pytest.approx(10000 - trade["price"])

    add = await _say(client, "add paypal")
    assert add["actions"]["watchlist_changes"][0]["status"] == "executed"
    assert "PYPL" in get_watchlist_tickers()

    remove = await _say(client, "remove paypal")
    assert remove["actions"]["watchlist_changes"][0]["status"] == "executed"
    assert "PYPL" not in get_watchlist_tickers()

    again = await _say(client, "remove paypal")
    change = again["actions"]["watchlist_changes"][0]
    assert change["status"] == "failed" and "not on the watchlist" in change["error"]

    plain = await _say(client, "how am I doing?")
    assert plain["content"] == "This is a mock response."
    assert plain["actions"] == {"watchlist_changes": [], "trades": []}

    history = (await client.get("/api/chat")).json()["messages"]
    assert len(history) == 12
    assert [m["role"] for m in history[:2]] == ["user", "assistant"]
    assert history[0] == {
        "role": "user",
        "content": "sell my apple",
        "actions": None,
        "created_at": history[0]["created_at"],
    }
    assert history[1]["actions"]["trades"][0]["status"] == "failed"
