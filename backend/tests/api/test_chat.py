# backend/tests/api/test_chat.py
"""GET and POST /api/chat over HTTP in mock mode (PLAN.md §8-9, CHAT-01/04/05/07)."""

import re

import pytest

CHAT = "/api/chat"
ISO_UTC = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")


@pytest.fixture
async def aapl(frozen_cache):
    """AAPL frozen at exactly 190.00."""
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


# --- tracer: one path through every layer ---


async def test_mock_buy_executes_stores_and_restores(client, aapl):
    resp = await client.post(CHAT, json={"message": "buy 1 AAPL"})
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) == {"role", "content", "actions", "created_at"}
    assert body["role"] == "assistant"
    assert body["content"] == "Buying 1 share of AAPL."
    assert body["actions"] == {
        "watchlist_changes": [],
        "trades": [
            {
                "ticker": "AAPL",
                "side": "buy",
                "quantity": 1.0,
                "price": 190.0,
                "status": "executed",
                "error": None,
            }
        ],
    }
    assert ISO_UTC.match(body["created_at"])

    history = (await client.get(CHAT)).json()
    assert history == {
        "messages": [
            {
                "role": "user",
                "content": "buy 1 AAPL",
                "actions": None,
                "created_at": body["created_at"],
            },
            body,
        ]
    }

    portfolio = (await client.get("/api/portfolio")).json()
    positions = {p["ticker"]: p for p in portfolio["positions"]}
    assert positions["AAPL"]["quantity"] == 1.0
    assert positions["AAPL"]["avg_cost"] == 190.0
    assert portfolio["cash_balance"] == 9810.0
