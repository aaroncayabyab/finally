# backend/tests/api/test_chat_failures.py
"""Chat failures and concurrency: nothing stored on failure, single flight, a live stream.

PLAN.md §9 ("If the call fails, times out or returns malformed output, nothing is executed
or stored"), CHAT-06 and CHAT-09. Slow clients block on an asyncio.Event the test sets,
never on time.sleep, so the event loop stays free.
"""

import asyncio

import pytest

from app.database import DEFAULT_USER, connect
from app.errors import (
    BUSY_DETAIL,
    FAILED_DETAIL,
    TIMEOUT_DETAIL,
    UNAVAILABLE_DETAIL,
    LLMFailed,
    LLMTimeout,
    LLMUnavailable,
)
from app.llm import LLMReply, LLMTrade, MockLLMClient
from app.services.chat import ChatService
from tests.asgi import read_stream

CHAT = "/api/chat"
TRADE = "/api/portfolio/trade"
RESET = "/api/portfolio/reset"

BUY_AAPL = LLMReply(
    message="Submitting a buy of 1 AAPL.",
    trades=[LLMTrade(ticker="AAPL", side="buy", quantity=1)],
    watchlist_changes=[],
)


class ScriptedClient:
    """A model that plays one outcome per call: a reply to return or an error to raise.

    When `gate` is set, each call first waits for it; `entered` is set when a call starts.
    """

    def __init__(self, *outcomes: LLMReply | Exception, gate: asyncio.Event | None = None):
        self._outcomes = list(outcomes)
        self._gate = gate
        self.entered = asyncio.Event()
        self.calls = 0

    def ensure_available(self) -> None:
        pass

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        self.calls += 1
        self.entered.set()
        if self._gate is not None:
            await self._gate.wait()
        outcome = self._outcomes[min(self.calls, len(self._outcomes)) - 1]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome.model_copy(deep=True)


class WaitingMock(MockLLMClient):
    """The real mock, held at a gate, to show the guard lives in ChatService."""

    def __init__(self, gate: asyncio.Event) -> None:
        self._gate = gate
        self.entered = asyncio.Event()

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        self.entered.set()
        await self._gate.wait()
        return await super().complete(messages)


def use(app, client) -> None:
    app.state.chat_service = ChatService(app.state.portfolio, client)


def account() -> tuple:
    """Everything a chat turn may write: cash, positions, trades, watchlist, messages."""
    with connect() as conn:

        def rows(sql: str) -> list[tuple]:
            return [tuple(r) for r in conn.execute(sql)]

        cash = conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (DEFAULT_USER,)
        ).fetchone()[0]
        return (
            cash,
            rows("SELECT ticker, quantity, avg_cost FROM positions ORDER BY ticker"),
            rows("SELECT ticker, side, quantity, price FROM trades ORDER BY id"),
            rows("SELECT ticker FROM watchlist ORDER BY ticker"),
            rows("SELECT role, content, actions FROM chat_messages ORDER BY id"),
        )


def counts() -> tuple[int, int]:
    """(chat messages, trades)."""
    with connect() as conn:
        return (
            conn.execute("SELECT COUNT(*) FROM chat_messages").fetchone()[0],
            conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0],
        )


@pytest.fixture
async def aapl(frozen_cache):
    frozen_cache.update("AAPL", 190.0, 190.0)
    return frozen_cache


# --- nothing executed or stored on failure (CHAT-06, Pitfall 3) ---


@pytest.mark.parametrize(
    ("error", "status", "detail"),
    [
        (LLMFailed(), 502, FAILED_DETAIL),
        (LLMTimeout(), 504, TIMEOUT_DETAIL),
        (LLMUnavailable(), 503, UNAVAILABLE_DETAIL),
    ],
    ids=["failed", "timeout", "unavailable"],
)
async def test_a_failed_call_changes_nothing(client, running_app, aapl, error, status, detail):
    assert (
        await client.post(TRADE, json={"ticker": "AAPL", "side": "buy", "quantity": 2})
    ).is_success
    before = account()
    use(running_app, ScriptedClient(error))

    resp = await client.post(CHAT, json={"message": "buy 1 AAPL and add PYPL"})

    assert resp.status_code == status
    assert resp.json() == {"detail": detail}
    assert account() == before
    assert before[4] == []  # chat_messages is still empty
    assert (await client.get(CHAT)).json() == {"messages": []}


async def test_the_fixed_details_never_carry_library_text(client, running_app, aapl):
    use(running_app, ScriptedClient(LLMFailed()))
    detail = (await client.post(CHAT, json={"message": "hi"})).json()["detail"]
    assert detail == "The AI assistant couldn't respond. Nothing was executed. Try again."
    use(running_app, ScriptedClient(LLMTimeout()))
    detail = (await client.post(CHAT, json={"message": "hi"})).json()["detail"]
    assert detail == "The AI assistant took too long to respond. Nothing was executed. Try again."


async def test_the_next_message_after_a_502_succeeds(client, running_app, aapl):
    use(running_app, ScriptedClient(LLMFailed(), BUY_AAPL))
    assert (await client.post(CHAT, json={"message": "buy"})).status_code == 502
    resp = await client.post(CHAT, json={"message": "buy"})
    assert resp.status_code == 200
    assert resp.json()["actions"]["trades"][0]["status"] == "executed"
    assert counts() == (2, 1)


# --- single flight (CHAT-09, Pitfall 11) ---


async def test_two_concurrent_messages_give_one_200_and_one_409(client, running_app, aapl):
    gate = asyncio.Event()
    llm = ScriptedClient(BUY_AAPL, gate=gate)
    use(running_app, llm)

    first = asyncio.create_task(client.post(CHAT, json={"message": "buy"}))
    await asyncio.wait_for(llm.entered.wait(), 2)
    second = await client.post(CHAT, json={"message": "buy"})

    assert second.status_code == 409
    assert second.json() == {"detail": BUSY_DETAIL}
    assert BUSY_DETAIL == "Another message is still being processed. Try again in a moment."
    assert llm.calls == 1  # the rejected message never reached the model
    assert counts() == (0, 0)

    gate.set()
    assert (await asyncio.wait_for(first, 2)).status_code == 200
    assert counts() == (2, 1)  # exactly one executed trade

    third = await client.post(CHAT, json={"message": "buy"})
    assert third.status_code == 200  # the guard was released
    assert counts() == (4, 2)


async def test_the_guard_also_holds_in_mock_mode(client, running_app, aapl):
    gate = asyncio.Event()
    mock = WaitingMock(gate)
    use(running_app, mock)

    first = asyncio.create_task(client.post(CHAT, json={"message": "buy"}))
    await asyncio.wait_for(mock.entered.wait(), 2)
    second = await client.post(CHAT, json={"message": "buy"})
    assert second.status_code == 409
    assert second.json() == {"detail": BUSY_DETAIL}

    gate.set()
    resp = await asyncio.wait_for(first, 2)
    assert resp.status_code == 200
    assert resp.json()["content"] == "Buying 1 share of AAPL."
    assert counts() == (2, 1)
    assert (await client.post(CHAT, json={"message": "hello"})).status_code == 200


async def test_the_guard_is_released_after_a_failure_while_busy(client, running_app, aapl):
    gate = asyncio.Event()
    llm = ScriptedClient(LLMTimeout(), BUY_AAPL, gate=gate)
    use(running_app, llm)

    first = asyncio.create_task(client.post(CHAT, json={"message": "buy"}))
    await asyncio.wait_for(llm.entered.wait(), 2)
    assert (await client.post(CHAT, json={"message": "buy"})).status_code == 409
    gate.set()
    assert (await asyncio.wait_for(first, 2)).status_code == 504
    assert counts() == (0, 0)
    assert (await client.post(CHAT, json={"message": "buy"})).status_code == 200


# --- the app stays live during a slow LLM call (edge CHAT-01, CHAT-06 concurrency) ---


async def test_prices_stream_and_manual_trades_fill_while_the_llm_waits(client, running_app):
    gate = asyncio.Event()
    llm = ScriptedClient(LLMFailed(), gate=gate)
    use(running_app, llm)

    chat = asyncio.create_task(client.post(CHAT, json={"message": "buy"}))
    await asyncio.wait_for(llm.entered.wait(), 2)

    status, _, chunks = await read_stream(running_app, "/api/stream/prices", 3, timeout=3.0)
    assert status == 200
    assert sum(c.startswith("data: ") for c in chunks) >= 2
    assert not chat.done()  # the stream delivered while the model was still thinking

    trade = await client.post(TRADE, json={"ticker": "AAPL", "side": "buy", "quantity": 1})
    assert trade.status_code == 200
    assert not chat.done()

    gate.set()
    assert (await asyncio.wait_for(chat, 2)).status_code == 502
    assert counts() == (0, 1)  # the manual trade stands; the failed chat stored nothing


# --- a reset cannot split a turn (edge CHAT-05 concurrency, Pitfall 13) ---


async def test_a_reset_before_the_turn_applies_leaves_the_whole_turn(
    client, running_app, aapl, monkeypatch
):
    portfolio = running_app.state.portfolio
    original = portfolio.apply_chat_turn

    async def reset_first(*args, **kwargs):
        assert (await client.post(RESET)).status_code == 200
        return await original(*args, **kwargs)

    monkeypatch.setattr(portfolio, "apply_chat_turn", reset_first)
    use(running_app, ScriptedClient(BUY_AAPL))
    assert (await client.post(CHAT, json={"message": "buy"})).status_code == 200
    assert counts() == (2, 1)  # the turn landed wholly after the reset
    assert [m["role"] for m in (await client.get(CHAT)).json()["messages"]] == [
        "user",
        "assistant",
    ]


async def test_a_reset_during_the_turn_wipes_the_whole_turn(client, running_app, aapl, monkeypatch):
    portfolio = running_app.state.portfolio
    original = portfolio.apply_chat_turn
    resets: list[asyncio.Task] = []

    async def reset_racing(*args, **kwargs):
        # Sent while the turn is between its LLM call and apply_chat_turn; the turn takes
        # the portfolio lock first, so the reset waits and lands wholly after it.
        resets.append(asyncio.create_task(client.post(RESET)))
        return await original(*args, **kwargs)

    monkeypatch.setattr(portfolio, "apply_chat_turn", reset_racing)
    use(running_app, ScriptedClient(BUY_AAPL))
    resp = await client.post(CHAT, json={"message": "buy"})
    assert resp.status_code == 200
    assert resp.json()["actions"]["trades"][0]["status"] == "executed"
    assert (await asyncio.wait_for(resets[0], 2)).status_code == 200
    assert counts() == (0, 0)  # never chat rows describing a trade the reset removed
    assert (await client.get("/api/portfolio")).json()["cash_balance"] == 10000.0


async def test_a_reset_racing_a_slow_turn_never_splits_it(client, running_app, aapl):
    gate = asyncio.Event()
    llm = ScriptedClient(BUY_AAPL, gate=gate)
    use(running_app, llm)

    chat = asyncio.create_task(client.post(CHAT, json={"message": "buy"}))
    await asyncio.wait_for(llm.entered.wait(), 2)
    gate.set()
    reset = asyncio.create_task(client.post(RESET))
    chat_resp, reset_resp = await asyncio.wait_for(asyncio.gather(chat, reset), 3)

    assert chat_resp.status_code == 200
    assert reset_resp.status_code == 200
    assert counts() in {(2, 1), (0, 0)}  # wholly after the reset, or wholly wiped by it
