# backend/tests/api/test_chat.py
"""GET and POST /api/chat over HTTP in mock mode (PLAN.md §8-9, CHAT-01/04/05/07)."""

import math
import re
from decimal import Decimal

import pytest

import app.services.portfolio as portfolio_module
from app.database import connect
from app.errors import UNAVAILABLE_DETAIL
from app.llm import LLMReply, LLMTrade, LLMWatchlistChange, UnavailableLLMClient
from app.services.chat import ChatService, plan_actions
from app.services.portfolio import TradeCommand, WatchCommand

CHAT = "/api/chat"
ISO_UTC = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")


@pytest.fixture
async def aapl(frozen_cache):
    """AAPL frozen at exactly 190.00."""
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


def chat_rows() -> list[tuple[int, str, str, str | None, str]]:
    with connect() as conn:
        return [
            tuple(r)
            for r in conn.execute(
                "SELECT id, role, content, actions, created_at FROM chat_messages ORDER BY id"
            )
        ]


def table_count(table: str) -> int:
    with connect() as conn:
        return conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


def assert_detail(resp, status: int) -> str:
    assert resp.status_code == status
    detail = resp.json()["detail"]
    assert isinstance(detail, str)
    return detail


class FixedClient:
    """A model that always returns one prepared reply."""

    def __init__(self, reply: LLMReply) -> None:
        self._reply = reply

    def ensure_available(self) -> None:
        pass

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        return self._reply.model_copy(deep=True)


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


# --- 503 without a usable client ---


async def test_unavailable_returns_503_and_stores_nothing(client, running_app, aapl):
    running_app.state.chat_service = ChatService(
        running_app.state.portfolio, UnavailableLLMClient()
    )
    resp = await client.post(CHAT, json={"message": "buy 1 AAPL"})
    assert assert_detail(resp, 503) == UNAVAILABLE_DETAIL
    assert UNAVAILABLE_DETAIL == (
        "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. "
        "Everything else works without it."
    )
    assert (await client.get(CHAT)).json() == {"messages": []}
    assert table_count("trades") == 0
    assert (await client.get("/api/portfolio")).status_code == 200
    assert (await client.get("/api/watchlist")).status_code == 200


# --- request validation (edge CHAT-01 empty) ---


@pytest.mark.parametrize(
    "payload",
    [
        {"message": ""},
        {"message": "   "},
        {"message": "x" * 2001},
        {"message": "hi", "extra": 1},
        {"message": 5},
        {},
    ],
    ids=["empty", "whitespace", "too-long", "extra-field", "not-a-string", "no-message"],
)
async def test_bad_message_is_422_and_stores_nothing(client, payload):
    detail = assert_detail(await client.post(CHAT, json=payload), 422)
    assert detail
    assert chat_rows() == []


async def test_missing_body_is_422(client):
    assert assert_detail(await client.post(CHAT), 422) == "Request body is required"
    assert chat_rows() == []


async def test_cross_origin_post_is_403(client):
    resp = await client.post(
        CHAT, json={"message": "buy"}, headers={"Origin": "http://evil.example"}
    )
    assert assert_detail(resp, 403) == "Cross-origin request rejected"
    assert chat_rows() == []


async def test_message_at_the_cap_is_accepted(client):
    resp = await client.post(CHAT, json={"message": "x" * 2000})
    assert resp.status_code == 200
    assert resp.json()["content"] == "This is a mock response."


async def test_message_is_stripped_before_storage(client):
    assert (await client.post(CHAT, json={"message": "  hello  "})).status_code == 200
    assert (await client.get(CHAT)).json()["messages"][0]["content"] == "hello"


# --- encoding (edge CHAT-01 encoding) ---


async def test_unicode_newlines_and_markup_round_trip_verbatim(client):
    text = 'Café ✓ 📈\nline two <b>hi</b> & "quotes"'
    assert (await client.post(CHAT, json={"message": text})).status_code == 200
    resp = await client.get(CHAT)
    assert resp.headers["content-type"].startswith("application/json")
    assert resp.json()["messages"][0]["content"] == text
    assert chat_rows()[0][2] == text


# --- the mock table over HTTP (PLAN.md §9, CHAT-07) ---


async def test_other_message_gets_default_reply_with_empty_actions(client):
    body = (await client.post(CHAT, json={"message": "hello"})).json()
    assert body["content"] == "This is a mock response."
    assert body["actions"] == {"watchlist_changes": [], "trades": []}
    stored = (await client.get(CHAT)).json()["messages"][1]
    assert stored["actions"] == {"watchlist_changes": [], "trades": []}


async def test_sell_without_shares_is_a_failed_trade(client, aapl):
    body = (await client.post(CHAT, json={"message": "sell 1 AAPL"})).json()
    assert body["content"] == "Selling 1 share of AAPL."
    assert body["actions"] == {
        "watchlist_changes": [],
        "trades": [
            {
                "ticker": "AAPL",
                "side": "sell",
                "quantity": 1.0,
                "price": None,
                "status": "failed",
                "error": "Insufficient shares",
            }
        ],
    }
    assert table_count("trades") == 0


async def test_add_then_remove_pypl(client):
    body = (await client.post(CHAT, json={"message": "Add PYPL please"})).json()
    assert body["content"] == "Adding PYPL to your watchlist."
    assert body["actions"] == {
        "watchlist_changes": [
            {"ticker": "PYPL", "action": "add", "status": "executed", "error": None}
        ],
        "trades": [],
    }
    watched = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert "PYPL" in watched

    body = (await client.post(CHAT, json={"message": "REMOVE it"})).json()
    assert body["content"] == "Removing PYPL from your watchlist."
    assert body["actions"]["watchlist_changes"] == [
        {"ticker": "PYPL", "action": "remove", "status": "executed", "error": None}
    ]
    watched = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert "PYPL" not in watched


async def test_remove_unwatched_is_a_failed_change(client):
    body = (await client.post(CHAT, json={"message": "remove"})).json()
    assert body["actions"]["watchlist_changes"] == [
        {
            "ticker": "PYPL",
            "action": "remove",
            "status": "failed",
            "error": "PYPL is not on the watchlist",
        }
    ]


# --- idempotency (edge CHAT-07) ---


async def test_buy_twice_executes_twice(client, aapl):
    for _ in range(2):
        body = (await client.post(CHAT, json={"message": "buy"})).json()
        assert body["actions"]["trades"][0]["status"] == "executed"
    positions = (await client.get("/api/portfolio")).json()["positions"]
    assert [(p["ticker"], p["quantity"]) for p in positions] == [("AAPL", 2.0)]
    assert len(chat_rows()) == 4


async def test_add_twice_is_executed_twice_and_watched_once(client):
    for _ in range(2):
        body = (await client.post(CHAT, json={"message": "add"})).json()
        assert body["actions"]["watchlist_changes"][0]["status"] == "executed"
    watched = [t["ticker"] for t in (await client.get("/api/watchlist")).json()["tickers"]]
    assert watched.count("PYPL") == 1


# --- history order and storage (edge CHAT-05) ---


async def test_fresh_database_has_no_messages(client):
    assert (await client.get(CHAT)).json() == {"messages": []}


async def test_reset_clears_the_conversation(client):
    assert (await client.post(CHAT, json={"message": "hello"})).status_code == 200
    assert (await client.post("/api/portfolio/reset")).status_code == 200
    assert (await client.get(CHAT)).json() == {"messages": []}


async def test_turn_rows_are_adjacent_and_share_created_at(client):
    await client.post(CHAT, json={"message": "hello"})
    (uid, urole, _, uactions, uat), (aid, arole, _, aactions, aat) = chat_rows()
    assert (urole, arole) == ("user", "assistant")
    assert aid == uid + 1
    assert uat == aat
    assert uactions is None
    assert aactions is not None


async def test_history_is_ordered_by_id_within_one_second(client, monkeypatch):
    monkeypatch.setattr(portfolio_module, "utc_now_iso", lambda: "2026-12-11T15:30:00Z")
    texts = ["first", "second", "third"]
    for text in texts:
        assert (await client.post(CHAT, json={"message": text})).status_code == 200
    messages = (await client.get(CHAT)).json()["messages"]
    assert [m["content"] for m in messages if m["role"] == "user"] == texts
    assert [m["role"] for m in messages] == ["user", "assistant"] * 3
    assert {m["created_at"] for m in messages} == {"2026-12-11T15:30:00Z"}


async def test_recent_chat_returns_the_newest_rows_oldest_first(client, running_app):
    for i in range(3):
        await client.post(CHAT, json={"message": f"msg {i}"})
    recent = await running_app.state.portfolio.recent_chat(limit=3)
    assert [m["content"] for m in recent] == [
        "This is a mock response.",
        "msg 2",
        "This is a mock response.",
    ]


# --- validating LLM actions (D-3, CHAT-04) ---


def test_plan_actions_turns_valid_actions_into_commands():
    reply = LLMReply(
        message="ok",
        trades=[LLMTrade(ticker=" nvda ", side="buy", quantity=2.5)],
        watchlist_changes=[LLMWatchlistChange(ticker="brk.b", action="add")],
    )
    watch, trades = plan_actions(reply)
    assert watch == [WatchCommand("BRK.B", "add")]
    assert trades == [TradeCommand("NVDA", "buy", Decimal("2.5"))]


def test_plan_actions_fails_bad_values_with_readable_errors():
    reply = LLMReply(
        message="ok",
        trades=[
            LLMTrade(ticker="not a ticker!!", side="buy", quantity=1),
            LLMTrade(ticker="AAPL", side="buy", quantity=-1),
            LLMTrade(ticker="AAPL", side="sell", quantity=1.23456),
            LLMTrade(ticker="AAPL", side="buy", quantity=math.nan),
            LLMTrade(ticker="AAPL", side="buy", quantity=math.inf),
        ],
        watchlist_changes=[LLMWatchlistChange(ticker="not a ticker!!", action="add")],
    )
    watch, trades = plan_actions(reply)
    assert watch == [
        {
            "ticker": "NOT A TICKER",
            "action": "add",
            "status": "failed",
            "error": "Invalid ticker: 'not a ticker!!'",
        }
    ]
    assert all(isinstance(t, dict) and t["status"] == "failed" for t in trades)
    assert [t["ticker"] for t in trades] == ["NOT A TICKER", "AAPL", "AAPL", "AAPL", "AAPL"]
    assert [t["quantity"] for t in trades] == [1.0, -1.0, 1.23456, None, None]
    assert all(t["price"] is None for t in trades)
    assert trades[0]["error"] == "ticker: Invalid ticker: 'not a ticker!!'"
    assert trades[1]["error"] == "quantity: Input should be greater than 0"
    assert trades[2]["error"] == "quantity: Quantity can have at most 4 decimal places"
    assert trades[3]["error"].startswith("quantity: ")
    assert trades[4]["error"].startswith("quantity: ")


async def test_bad_actions_fail_alone_and_store_as_valid_json(client, running_app, aapl):
    reply = LLMReply(
        message="Mixed bag.",
        trades=[
            LLMTrade(ticker="AAPL", side="buy", quantity=math.nan),
            LLMTrade(ticker="AAPL", side="buy", quantity=2),
            LLMTrade(ticker="apple inc", side="buy", quantity=1),
        ],
        watchlist_changes=[
            LLMWatchlistChange(ticker="???", action="add"),
            LLMWatchlistChange(ticker="pypl", action="add"),
        ],
    )
    running_app.state.chat_service = ChatService(running_app.state.portfolio, FixedClient(reply))
    body = (await client.post(CHAT, json={"message": "do it"})).json()
    assert [c["status"] for c in body["actions"]["watchlist_changes"]] == ["failed", "executed"]
    assert [t["status"] for t in body["actions"]["trades"]] == ["failed", "executed", "failed"]
    assert body["actions"]["trades"][0]["quantity"] is None
    assert body["actions"]["trades"][1]["price"] == 190.0
    stored = chat_rows()[1][3]
    assert "NaN" not in stored and "Infinity" not in stored
    assert (await client.get(CHAT)).json()["messages"][1] == body
