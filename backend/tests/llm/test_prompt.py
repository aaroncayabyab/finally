# backend/tests/llm/test_prompt.py
"""The prompt sent to the model: system prompt, portfolio context, history, new message (CHAT-03).

PLAN.md §9 "How It Works" steps 1-3 and "System Prompt Guidance".
"""

import json

import pytest

import app.llm as llm
from app.database import DEFAULT_USER, connect
from app.llm import LLMReply
from app.market import PriceCache
from app.market.simulator import SimulatorDataSource
from app.services.chat import ChatService
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers

CONTEXT_PREFIX = "Current portfolio (JSON):"

PORTFOLIO = {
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
WATCHLIST = [
    {"ticker": "AAPL", "price": 192.5, "previous_price": 192.31, "reference_price": 190.0},
    {"ticker": "PYPL", "price": None, "previous_price": None, "reference_price": None},
    {"ticker": "ZZZZ", "price": 5.0, "previous_price": 5.0, "reference_price": None},
]
CONTEXT = {"portfolio": PORTFOLIO, "watchlist": WATCHLIST}


def context_json(messages: list[dict[str, str]]) -> dict:
    content = messages[1]["content"]
    assert content.startswith(CONTEXT_PREFIX)
    return json.loads(content.removeprefix(CONTEXT_PREFIX))


def assistant(content: str, actions: dict | None) -> dict[str, object]:
    return {
        "role": "assistant",
        "content": content,
        "actions": actions,
        "created_at": "2026-12-11T15:30:00Z",
    }


def trade(ticker, side, quantity, price, error=None) -> dict[str, object]:
    return {
        "ticker": ticker,
        "side": side,
        "quantity": quantity,
        "price": price,
        "status": "failed" if error else "executed",
        "error": error,
    }


def rendered(row: dict[str, object]) -> str:
    """The content one history row becomes in the prompt."""
    return llm.build_messages(CONTEXT, [row], "next")[2]["content"]


# --- message order ---


def test_messages_are_system_context_history_then_the_new_message():
    history = [
        {"role": "user", "content": "hi", "actions": None, "created_at": "x"},
        assistant("Hello.", {"watchlist_changes": [], "trades": []}),
    ]
    messages = llm.build_messages(CONTEXT, history, "  buy 1 AAPL\n")
    assert [m["role"] for m in messages] == ["system", "system", "user", "assistant", "user"]
    assert messages[0] == {"role": "system", "content": llm.SYSTEM_PROMPT}
    assert messages[1]["content"].startswith(CONTEXT_PREFIX)
    assert messages[2:4] == [
        {"role": "user", "content": "hi"},
        {"role": "assistant", "content": "Hello."},
    ]
    assert messages[-1] == {"role": "user", "content": "  buy 1 AAPL\n"}
    assert all(set(m) == {"role", "content"} for m in messages)


def test_no_history_gives_three_messages():
    messages = llm.build_messages(CONTEXT, [], "hello")
    assert [m["role"] for m in messages] == ["system", "system", "user"]


# --- the system prompt (PLAN.md §9 System Prompt Guidance) ---


@pytest.mark.parametrize(
    "phrase",
    [
        "finally, an ai trading assistant",
        "concentration",
        "p&l",
        "reasoning",
        "only when the user",
        "proactive",
        "same reply",
        "submitted",
        "never describe a trade as completed",
        "concise",
        "data-driven",
        "markdown",
        "at most 10 trades",
        "at most 10 watchlist changes",
        "4 decimal places",
        "1 to 5 letters",
        "urgency",
        "fear of missing out",
        "guaranteed",
    ],
)
def test_system_prompt_states_each_rule(phrase):
    assert phrase in llm.SYSTEM_PROMPT.lower()


# --- the context message ---


def test_context_holds_the_portfolio_and_watchlist():
    data = context_json(llm.build_messages(CONTEXT, [], "hi"))
    assert data == {
        "cash_balance": 8100.0,
        "total_value": 10025.0,
        "unrealized_pnl": 25.0,
        "positions": [
            {
                "ticker": "AAPL",
                "quantity": 10.0,
                "avg_cost": 190.0,
                "current_price": 192.5,
                "unrealized_pnl": 25.0,
                "unrealized_pnl_percent": 1.32,
            }
        ],
        "watchlist": [
            {"ticker": "AAPL", "price": 192.5, "change_percent": 1.32},
            {"ticker": "PYPL", "price": None, "change_percent": None},
            {"ticker": "ZZZZ", "price": 5.0, "change_percent": None},
        ],
    }


def test_context_is_compact_json():
    content = llm.build_messages(CONTEXT, [], "hi")[1]["content"]
    assert ", " not in content.removeprefix(CONTEXT_PREFIX)
    assert '": ' not in content


def test_unknown_totals_stay_null():
    portfolio = dict(PORTFOLIO, total_value=None, unrealized_pnl=None)
    portfolio["positions"] = [
        dict(
            PORTFOLIO["positions"][0],
            current_price=None,
            market_value=None,
            unrealized_pnl=None,
            unrealized_pnl_percent=None,
        )
    ]
    data = context_json(llm.build_messages({"portfolio": portfolio, "watchlist": []}, [], "hi"))
    assert data["total_value"] is None
    assert data["unrealized_pnl"] is None
    assert data["positions"][0]["current_price"] is None
    assert data["watchlist"] == []


def test_zero_reference_price_gives_null_change():
    watch = [{"ticker": "X", "price": 1.0, "previous_price": 1.0, "reference_price": 0.0}]
    data = context_json(llm.build_messages({"portfolio": PORTFOLIO, "watchlist": watch}, [], "x"))
    assert data["watchlist"] == [{"ticker": "X", "price": 1.0, "change_percent": None}]


# --- history rendering (PLAN.md §9: the model sees past action results) ---


def test_action_results_follow_the_assistant_text_watchlist_first():
    row = assistant(
        "Submitting both.",
        {
            "watchlist_changes": [
                {"ticker": "PYPL", "action": "add", "status": "executed", "error": None}
            ],
            "trades": [
                trade("NVDA", "buy", 10.0, 812.4),
                trade("AAPL", "sell", 1.0, None, "Insufficient shares"),
            ],
        },
    )
    assert rendered(row) == (
        "Submitting both.\n\nAction results: add PYPL executed; "
        "buy 10 NVDA executed at $812.40; sell 1 AAPL failed: Insufficient shares"
    )


def test_failed_watchlist_change_shows_its_reason():
    row = assistant(
        "Removing.",
        {
            "watchlist_changes": [
                {
                    "ticker": "PYPL",
                    "action": "remove",
                    "status": "failed",
                    "error": "PYPL is not on the watchlist",
                }
            ],
            "trades": [],
        },
    )
    assert rendered(row) == (
        "Removing.\n\nAction results: remove PYPL failed: PYPL is not on the watchlist"
    )


@pytest.mark.parametrize(
    ("quantity", "text"),
    [
        (10.0, "10"),
        (2.5, "2.5"),
        (0.0001, "0.0001"),
        (0.00001, "0.00001"),
        (1000000.0, "1000000"),
        (None, "?"),
    ],
)
def test_quantities_print_without_trailing_zeros_or_exponents(quantity, text):
    row = assistant("x", {"watchlist_changes": [], "trades": [trade("AAPL", "buy", quantity, 1.0)]})
    assert rendered(row) == f"x\n\nAction results: buy {text} AAPL executed at $1.00"


@pytest.mark.parametrize(
    "actions", [None, {"watchlist_changes": [], "trades": []}], ids=["null", "empty"]
)
def test_assistant_without_actions_renders_its_content_only(actions):
    assert rendered(assistant("Just text.", actions)) == "Just text."


def test_user_rows_render_their_content_only():
    row = {"role": "user", "content": "buy 1 AAPL", "actions": None, "created_at": "x"}
    assert llm.build_messages(CONTEXT, [row], "next")[2] == {
        "role": "user",
        "content": "buy 1 AAPL",
    }


# --- through ChatService: the newest 20 stored rows, oldest first (Pitfall 9) ---


class RecordingClient:
    """A model that records every prompt and answers with no actions."""

    def __init__(self) -> None:
        self.calls: list[list[dict[str, str]]] = []

    def ensure_available(self) -> None:
        pass

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        self.calls.append(messages)
        return LLMReply(message="ok", trades=[], watchlist_changes=[])


@pytest.fixture
async def portfolio(db_path):
    """A Portfolio over a started simulator that will not tick during the test."""
    source = SimulatorDataSource(PriceCache(), update_interval=10, seed=1)
    await source.start(priced_tickers())
    yield Portfolio(source.cache, source)
    await source.stop()


def store_rows(count: int) -> None:
    with connect() as conn:
        conn.executemany(
            "INSERT INTO chat_messages (user_id, role, content, actions, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (
                    DEFAULT_USER,
                    "user" if i % 2 else "assistant",
                    f"row {i}",
                    None,
                    "2026-12-11T15:30:00Z",
                )
                for i in range(1, count + 1)
            ],
        )


async def test_the_client_gets_the_20_newest_rows_oldest_first(portfolio):
    store_rows(25)
    client = RecordingClient()
    await ChatService(portfolio, client).send("hello")
    (messages,) = client.calls
    assert messages[0] == {"role": "system", "content": llm.SYSTEM_PROMPT}
    assert messages[1]["content"].startswith(CONTEXT_PREFIX)
    assert [m["content"] for m in messages[2:-1]] == [f"row {i}" for i in range(6, 26)]
    assert [m["role"] for m in messages[2:-1]] == [
        "user" if i % 2 else "assistant" for i in range(6, 26)
    ]
    assert messages[-1] == {"role": "user", "content": "hello"}


async def test_the_context_comes_from_the_live_portfolio(portfolio):
    client = RecordingClient()
    await ChatService(portfolio, client).send("hello")
    data = context_json(client.calls[0])
    assert data["cash_balance"] == 10000.0
    assert data["positions"] == []
    watched = [w["ticker"] for w in data["watchlist"]]
    assert watched == ["AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"]
    assert all(isinstance(w["price"], float) for w in data["watchlist"])
    assert all(w["change_percent"] is not None for w in data["watchlist"])
