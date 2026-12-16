# backend/tests/llm/test_client.py
"""The mock reply table and the client factory (PLAN.md §9 LLM Mock Mode, CHAT-07)."""

import logging

import pytest

from app.errors import UNAVAILABLE_DETAIL, LLMUnavailable
from app.llm import (
    LLMReply,
    LLMTrade,
    LLMWatchlistChange,
    MockLLMClient,
    UnavailableLLMClient,
    create_llm_client,
)

# PLAN.md §9 table, byte for byte.
BUY = LLMReply(
    message="Buying 1 share of AAPL.",
    trades=[LLMTrade(ticker="AAPL", side="buy", quantity=1)],
    watchlist_changes=[],
)
SELL = LLMReply(
    message="Selling 1 share of AAPL.",
    trades=[LLMTrade(ticker="AAPL", side="sell", quantity=1)],
    watchlist_changes=[],
)
ADD = LLMReply(
    message="Adding PYPL to your watchlist.",
    trades=[],
    watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="add")],
)
REMOVE = LLMReply(
    message="Removing PYPL from your watchlist.",
    trades=[],
    watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="remove")],
)
DEFAULT = LLMReply(message="This is a mock response.", trades=[], watchlist_changes=[])


def user(text: str) -> list[dict[str, str]]:
    return [{"role": "system", "content": "context"}, {"role": "user", "content": text}]


# --- the table ---


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("BUY 2", BUY),
        ("sell", SELL),
        ("please add", ADD),
        ("Remove it", REMOVE),
        ("hello", DEFAULT),
    ],
    ids=["buy", "sell", "add", "remove", "default"],
)
async def test_each_row_maps_to_its_reply(text, expected):
    assert await MockLLMClient().complete(user(text)) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [("buy and sell", BUY), ("add then remove", ADD), ("sell, then add", SELL)],
    ids=["buy-before-sell", "add-before-remove", "sell-before-add"],
)
async def test_the_first_matching_row_wins(text, expected):
    assert await MockLLMClient().complete(user(text)) == expected


async def test_only_the_newest_message_is_read():
    messages = [
        {"role": "system", "content": "You may buy, sell, add or remove."},
        {"role": "user", "content": "buy 10 NVDA"},
        {"role": "assistant", "content": "Selling 1 share of AAPL."},
        {"role": "user", "content": "hello"},
    ]
    assert await MockLLMClient().complete(messages) == DEFAULT


async def test_each_call_returns_a_fresh_reply():
    client = MockLLMClient()
    first = await client.complete(user("buy"))
    first.trades[0].quantity = 99
    first.trades.append(LLMTrade(ticker="MSFT", side="buy", quantity=1))
    first.message = "changed"
    second = await client.complete(user("buy"))
    assert second is not first
    assert second == BUY


def test_mock_is_always_available():
    assert MockLLMClient().ensure_available() is None


# --- the factory ---


@pytest.mark.parametrize("value", ["true", " TRUE ", "True"])
def test_llm_mock_true_in_any_case_gives_the_mock(monkeypatch, caplog, value):
    monkeypatch.setenv("LLM_MOCK", value)
    with caplog.at_level(logging.INFO, logger="app.llm.client"):
        client = create_llm_client()
    assert isinstance(client, MockLLMClient)
    assert "mock" in caplog.text.lower()


@pytest.mark.parametrize("value", ["false", "", "1", "yes", None])
def test_any_other_value_leaves_chat_unavailable(monkeypatch, caplog, value):
    if value is None:
        monkeypatch.delenv("LLM_MOCK", raising=False)
    else:
        monkeypatch.setenv("LLM_MOCK", value)
    with caplog.at_level(logging.INFO, logger="app.llm.client"):
        client = create_llm_client()
    assert isinstance(client, UnavailableLLMClient)
    assert "unavailable" in caplog.text.lower()


def test_the_startup_log_never_shows_a_key(monkeypatch, caplog):
    secret = "sk-test-do-not-log-0123456789"
    monkeypatch.setenv("OPENAI_API_KEY", secret)
    monkeypatch.setenv("LLM_MOCK", "true")
    with caplog.at_level(logging.DEBUG):
        create_llm_client()
    assert caplog.records
    assert secret not in caplog.text


def test_unavailable_client_raises_the_fixed_detail():
    with pytest.raises(LLMUnavailable) as exc:
        UnavailableLLMClient().ensure_available()
    assert str(exc.value) == UNAVAILABLE_DETAIL


async def test_unavailable_client_never_completes():
    with pytest.raises(LLMUnavailable):
        await UnavailableLLMClient().complete(user("buy"))
