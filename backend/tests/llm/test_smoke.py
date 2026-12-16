# backend/tests/llm/test_smoke.py
"""The opt-in real-model smoke run, driven by a fake litellm.acompletion (prohibition P4).

The smoke module bills a real OpenAI call only when a human runs it with FINALLY_LIVE_LLM=1
and a key. Here it never reaches the network: either it refuses to start, or
litellm.acompletion is replaced for the test.
"""

import importlib
from types import SimpleNamespace

import litellm
import pytest

SECRET = "sk-test-SECRET-0123456789"
VALID = '{"message":"You hold $10,000 in cash.","trades":[],"watchlist_changes":[]}'


def smoke():
    """The module under test, imported on use so a missing module fails a test, not collection."""
    return importlib.import_module("app.llm.smoke")


def forbid_calls(monkeypatch) -> None:
    """Make any model call or client construction fail the test loudly."""

    async def no_call(**_kwargs):
        raise AssertionError("the smoke run must not call the model here")

    monkeypatch.setattr(litellm, "acompletion", no_call)


@pytest.mark.parametrize(
    ("live", "key"),
    [(None, SECRET), ("0", SECRET), ("true", SECRET), ("1", None), ("1", "   ")],
    ids=["unset", "zero", "true-word", "no-key", "blank-key"],
)
def test_main_refuses_to_run_unless_enabled_with_a_key(monkeypatch, capsys, live, key):
    if live is None:
        monkeypatch.delenv("FINALLY_LIVE_LLM", raising=False)
    else:
        monkeypatch.setenv("FINALLY_LIVE_LLM", live)
    if key is None:
        monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    else:
        monkeypatch.setenv("OPENAI_API_KEY", key)
    forbid_calls(monkeypatch)
    assert smoke().main() == 2
    out = capsys.readouterr().out
    assert "FINALLY_LIVE_LLM" in out
    assert SECRET not in out


def fake_acompletion(content=VALID):
    """Return a parsed reply on a normal call, and raise litellm.Timeout when timeout=0.5."""
    calls: list[dict] = []

    async def _call(**kwargs):
        calls.append(kwargs)
        if kwargs["timeout"] == 0.5:
            raise litellm.Timeout(message="Request timed out.", model="m", llm_provider="openai")
        message = SimpleNamespace(content=content, refusal=None)
        usage = SimpleNamespace(prompt_tokens=900, completion_tokens=40, total_tokens=940)
        choice = SimpleNamespace(message=message, finish_reason="stop")
        return SimpleNamespace(choices=[choice], usage=usage)

    return _call, calls


def enable(monkeypatch, acompletion) -> None:
    monkeypatch.setenv("FINALLY_LIVE_LLM", "1")
    monkeypatch.setenv("OPENAI_API_KEY", SECRET)
    monkeypatch.setattr(litellm, "acompletion", acompletion)


def test_main_reports_one_parsed_turn_and_one_timeout(monkeypatch, capsys):
    acompletion, calls = fake_acompletion()
    enable(monkeypatch, acompletion)
    assert smoke().main() == 0
    out = capsys.readouterr().out
    assert [c["timeout"] for c in calls] == [30.0, 0.5]
    assert calls[0]["messages"][-1] == {"role": "user", "content": "What's in my portfolio?"}
    assert calls[0]["model"] == "openai/gpt-6-luna"
    assert "finish_reason: stop" in out
    assert "You hold $10,000 in cash." in out
    assert "LLMTimeout" in out
    assert "Timeout" in out
    assert "940" in out  # usage is printed
    assert SECRET not in out


def test_main_fails_when_the_reply_does_not_parse(monkeypatch, capsys):
    acompletion, _ = fake_acompletion(content="not json")
    enable(monkeypatch, acompletion)
    assert smoke().main() == 1
    out = capsys.readouterr().out
    assert "LLMFailed" in out
    assert SECRET not in out
