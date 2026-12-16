# backend/tests/llm/test_litellm_client.py
"""The real-model client with a fake completion: call shape, failure mapping, parsing, logs.

No test here reaches the network. Every LiteLLMClient gets an injected `completion`, the
autouse fixture in tests/conftest.py clears OPENAI_API_KEY, and LITELLM_MODE=PRODUCTION is
set before litellm is imported (RESEARCH Pattern 2, Pitfalls 1, 2, 4, 5, 7; CHAT-02, CHAT-06).
"""

import asyncio
import importlib
import logging
import os
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
import litellm
import pytest

from app import llm
from app.database import connect
from app.errors import TIMEOUT_DETAIL, LLMFailed, LLMTimeout
from app.llm import MockLLMClient, UnavailableLLMClient, create_llm_client, response_format
from app.main import app, lifespan
from app.services.chat import ChatService

BACKEND_DIR = Path(__file__).resolve().parents[2]
SECRET = "sk-test-SECRET-0123456789"
MESSAGES = [
    {"role": "system", "content": "You are FinAlly."},
    {"role": "user", "content": "What's in my portfolio?"},
]
EMPTY = '{"message":"ok","trades":[],"watchlist_changes":[]}'
BUY_AAPL = (
    '{"message":"Submitting a buy of 1 AAPL.",'
    '"trades":[{"ticker":"AAPL","side":"buy","quantity":1}],"watchlist_changes":[]}'
)


def target():
    """The module under test, imported on use so a missing module fails a test, not collection."""
    return importlib.import_module("app.llm.litellm_client")


def response(content=EMPTY, finish_reason="stop", refusal=None):
    """A completion response shaped like LiteLLM's ModelResponse, as far as parse_reply reads."""
    message = SimpleNamespace(content=content, refusal=refusal)
    return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason=finish_reason)])


def fake_completion(content=EMPTY, finish_reason="stop", refusal=None, raises=None):
    """An async stand-in for litellm.acompletion that records its keyword arguments."""
    calls: list[dict] = []

    async def _call(**kwargs):
        calls.append(kwargs)
        if raises is not None:
            raise raises
        return response(content, finish_reason, refusal)

    return _call, calls


def make_client(**fake_kwargs):
    completion, calls = fake_completion(**fake_kwargs)
    return target().LiteLLMClient(SECRET, completion=completion), calls


# --- the package surface ---


def test_litellm_client_is_exported_from_app_llm():
    assert "LiteLLMClient" in llm.__all__


def test_the_client_is_always_available():
    client, _ = make_client()
    assert client.ensure_available() is None


# --- the call shape (CHAT-02, Pitfalls 2 and 4) ---


async def test_the_call_carries_exactly_the_verified_kwargs():
    client, calls = make_client()
    await client.complete(MESSAGES)
    assert len(calls) == 1
    kwargs = calls[0]
    assert kwargs == {
        "model": "openai/gpt-6-luna",
        "messages": MESSAGES,
        "response_format": response_format(),
        "reasoning_effort": "low",
        "timeout": 30.0,
        "num_retries": 0,
        "api_key": SECRET,
    }
    assert kwargs["messages"] is MESSAGES  # passed through unchanged


async def test_the_call_never_carries_params_that_break_or_bloat_it():
    client, calls = make_client()
    await client.complete(MESSAGES)
    forbidden = {"temperature", "drop_params", "stream", "max_tokens", "max_completion_tokens"}
    assert not forbidden & calls[0].keys()


def test_the_module_constants_match_the_plan():
    module = target()
    assert module.MODEL == "openai/gpt-6-luna"
    assert module.TIMEOUT_SECONDS == 30.0
    assert module.CEILING_MARGIN_SECONDS == 5.0


# --- timeouts map to 504 (Pitfall 1) ---


@pytest.mark.parametrize(
    "error",
    [litellm.Timeout(message="t", model="m", llm_provider="openai"), TimeoutError()],
    ids=["litellm-timeout", "builtin-timeout"],
)
async def test_a_timeout_raises_llm_timeout(error):
    client, _ = make_client(raises=error)
    with pytest.raises(LLMTimeout) as exc:
        await client.complete(MESSAGES)
    assert exc.value.__cause__ is error


async def test_the_outer_ceiling_stops_a_call_that_never_returns():
    async def never(**_kwargs):
        await asyncio.Event().wait()

    client = target().LiteLLMClient(SECRET, completion=never, timeout=0.01, ceiling_margin=0.05)
    start = time.monotonic()
    with pytest.raises(LLMTimeout):
        await client.complete(MESSAGES)
    assert time.monotonic() - start < 0.5


# --- every other failure maps to 502, and the log names the class only (Pitfall 1, T-03-27) ---


@pytest.mark.parametrize(
    "error",
    [
        litellm.APIConnectionError(message=f"boom {SECRET}", llm_provider="openai", model="m"),
        litellm.RateLimitError(message=f"slow down {SECRET}", llm_provider="openai", model="m"),
        litellm.AuthenticationError(message=f"bad key {SECRET}", llm_provider="openai", model="m"),
        RuntimeError(f"unexpected {SECRET}"),
    ],
    ids=["connection", "rate-limit", "auth", "runtime"],
)
async def test_any_other_error_raises_llm_failed_and_logs_only_its_class(caplog, error):
    client, _ = make_client(raises=error)
    with caplog.at_level(logging.DEBUG):
        with pytest.raises(LLMFailed) as exc:
            await client.complete(MESSAGES)
    assert exc.value.__cause__ is error
    warnings = [r for r in caplog.records if r.name == "app.llm.litellm_client"]
    assert [r.getMessage() for r in warnings] == [f"LLM call failed: {type(error).__name__}"]
    assert warnings[0].levelno == logging.WARNING
    assert SECRET not in caplog.text
    assert "What's in my portfolio?" not in caplog.text


# --- malformed replies map to 502 (CHAT-06, T-03-30) ---


@pytest.mark.parametrize(
    "fake_kwargs",
    [
        {"refusal": "no"},
        {"finish_reason": "length"},
        {"finish_reason": "content_filter"},
        {"content": None},
        {"content": "not json"},
        {"content": '{"message":"ok","watchlist_changes":[]}'},
        {"content": '{"message":"ok","trades":[],"watchlist_changes":[],"extra":1}'},
        {"content": '{"message":"ok","trades":[{"ticker":"AAPL"}],"watchlist_changes":[]}'},
    ],
    ids=[
        "refusal",
        "length",
        "content-filter",
        "null-content",
        "not-json",
        "missing-trades",
        "extra-key",
        "bad-trade",
    ],
)
async def test_a_malformed_reply_raises_llm_failed(fake_kwargs):
    client, _ = make_client(**fake_kwargs)
    with pytest.raises(LLMFailed):
        await client.complete(MESSAGES)


@pytest.mark.parametrize(
    "resp",
    [
        None,
        SimpleNamespace(choices=[]),
        SimpleNamespace(choices=None),
        SimpleNamespace(choices=[SimpleNamespace(finish_reason="stop")]),
    ],
    ids=["none", "no-choices", "null-choices", "no-message"],
)
def test_parse_reply_turns_a_broken_response_into_llm_failed(resp):
    with pytest.raises(LLMFailed):
        target().parse_reply(resp)


async def test_a_valid_reply_parses_to_llm_reply():
    client, _ = make_client(content=BUY_AAPL)
    reply = await client.complete(MESSAGES)
    assert reply.message == "Submitting a buy of 1 AAPL."
    assert [(t.ticker, t.side, t.quantity) for t in reply.trades] == [("AAPL", "buy", 1.0)]
    assert reply.watchlist_changes == []


async def test_non_ascii_reply_text_reaches_the_user_unchanged():
    content = '{"message":"Café 📈 ✓","trades":[],"watchlist_changes":[]}'
    client, _ = make_client(content=content)
    assert (await client.complete(MESSAGES)).message == "Café 📈 ✓"


# --- environment defaults and global LiteLLM settings (Pitfalls 4, 5, 7) ---


def test_construction_sets_production_mode_and_the_local_cost_map(monkeypatch):
    monkeypatch.delenv("LITELLM_MODE", raising=False)
    monkeypatch.delenv("LITELLM_LOCAL_MODEL_COST_MAP", raising=False)
    make_client()
    assert os.environ["LITELLM_MODE"] == "PRODUCTION"
    assert os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] == "True"
    assert litellm.drop_params is not True


def _fresh_interpreter(code: str, env: dict[str, str]) -> str:
    result = subprocess.run(
        [sys.executable, "-c", code],
        check=True,
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    return result.stdout.strip()


@pytest.mark.parametrize("mock", ["true", None], ids=["mock", "no-key"])
def test_mock_and_no_key_startups_never_load_litellm(tmp_path, mock):
    env = {k: v for k, v in os.environ.items() if k not in {"OPENAI_API_KEY", "LLM_MOCK"}}
    env["FINALLY_DB_PATH"] = str(tmp_path / "x.db")
    if mock is not None:
        env["LLM_MOCK"] = mock
    code = (
        "import sys\n"
        "import app.main\n"
        "from app.llm import create_llm_client\n"
        "print(type(create_llm_client()).__name__, 'litellm' in sys.modules)\n"
    )
    expected = "MockLLMClient False" if mock else "UnavailableLLMClient False"
    assert _fresh_interpreter(code, env) == expected


# --- the factory key branch ---


def test_llm_mock_wins_over_a_key(monkeypatch):
    monkeypatch.setenv("LLM_MOCK", "true")
    monkeypatch.setenv("OPENAI_API_KEY", SECRET)
    assert isinstance(create_llm_client(), MockLLMClient)


@pytest.mark.parametrize("mock", [None, "false"], ids=["unset", "false"])
def test_a_key_without_mock_gives_the_litellm_client(monkeypatch, caplog, mock):
    if mock is None:
        monkeypatch.delenv("LLM_MOCK", raising=False)
    else:
        monkeypatch.setenv("LLM_MOCK", mock)
    monkeypatch.setenv("OPENAI_API_KEY", f"  {SECRET}  ")
    with caplog.at_level(logging.DEBUG):
        client = create_llm_client()
    assert isinstance(client, target().LiteLLMClient)
    assert "gpt-6-luna" in caplog.text
    assert SECRET not in caplog.text


def test_a_blank_key_leaves_chat_unavailable(monkeypatch):
    monkeypatch.delenv("LLM_MOCK", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "   ")
    assert isinstance(create_llm_client(), UnavailableLLMClient)


# --- over HTTP: the real client's failures and successes go through ChatService ---


@pytest.fixture
async def http(db_path, monkeypatch):
    """The app with its lifespan running, AAPL priced at $190 and the simulator stopped."""
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        await app.state.market_source.stop()
        app.state.price_cache.update("AAPL", 190.0, 190.0)
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            yield c


def use_real_client(**fake_kwargs) -> None:
    completion, _ = fake_completion(**fake_kwargs)
    client = target().LiteLLMClient("sk-test", completion=completion)
    app.state.chat_service = ChatService(app.state.portfolio, client)


def stored() -> tuple[int, int]:
    """(chat messages, trades)."""
    with connect() as conn:
        return (
            conn.execute("SELECT COUNT(*) FROM chat_messages").fetchone()[0],
            conn.execute("SELECT COUNT(*) FROM trades").fetchone()[0],
        )


async def test_a_real_timeout_is_a_504_and_stores_nothing(http):
    use_real_client(raises=litellm.Timeout(message="t", model="m", llm_provider="openai"))
    resp = await http.post("/api/chat", json={"message": "buy 1 AAPL"})
    assert resp.status_code == 504
    assert resp.json() == {"detail": TIMEOUT_DETAIL}
    assert stored() == (0, 0)


async def test_a_valid_real_reply_executes_its_trade(http):
    use_real_client(content=BUY_AAPL)
    resp = await http.post("/api/chat", json={"message": "buy 1 AAPL"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["content"] == "Submitting a buy of 1 AAPL."
    assert body["actions"]["trades"][0]["status"] == "executed"
    assert stored() == (2, 1)
