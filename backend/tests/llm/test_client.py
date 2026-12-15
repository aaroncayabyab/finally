"""The LiteLLM call, with litellm.acompletion patched: no network."""

from types import SimpleNamespace

import httpx
import litellm
import pytest

from app.llm import client
from app.llm.client import LLMFailed, LLMTimeout, LLMUnavailable, call_llm
from app.llm.schema import ChatResponse

GOOD = '{"message": "Hi", "trades": [], "watchlist_changes": []}'


def _response(content):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])


@pytest.fixture
def api_key(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")


@pytest.fixture
def fake_completion(monkeypatch):
    calls = []

    def install(result=None, exc=None):
        async def fake(**kwargs):
            calls.append(kwargs)
            if exc is not None:
                raise exc
            return result

        monkeypatch.setattr(client.litellm, "acompletion", fake)
        return calls

    return install


async def test_call_passes_model_settings(api_key, fake_completion):
    calls = fake_completion(_response(GOOD))
    resp = await call_llm([{"role": "user", "content": "hi"}])
    assert resp.message == "Hi"
    kwargs = calls[0]
    assert kwargs["model"] == "openai/gpt-6-luna"
    assert kwargs["reasoning_effort"] == "low"
    assert kwargs["timeout"] == 30
    assert kwargs["response_format"] is ChatResponse


async def test_missing_key_is_unavailable(monkeypatch, fake_completion):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    calls = fake_completion(_response(GOOD))
    with pytest.raises(LLMUnavailable) as info:
        await call_llm([])
    assert info.value.status_code == 503
    assert calls == []


async def test_timeout_maps_to_504(api_key, fake_completion):
    fake_completion(exc=litellm.Timeout("slow", model="gpt-6-luna", llm_provider="openai"))
    with pytest.raises(LLMTimeout) as info:
        await call_llm([])
    assert info.value.status_code == 504


async def test_api_error_maps_to_502(api_key, fake_completion):
    request = httpx.Request("POST", "https://api.openai.com/v1/chat/completions")
    fake_completion(
        exc=litellm.APIError(
            status_code=500,
            message="boom",
            llm_provider="openai",
            model="gpt-6-luna",
            request=request,
        )
    )
    with pytest.raises(LLMFailed) as info:
        await call_llm([])
    assert info.value.status_code == 502


@pytest.mark.parametrize("content", [None, "", "{not json", '{"message": "x"}'])
async def test_malformed_output_maps_to_502(api_key, fake_completion, content):
    fake_completion(_response(content))
    with pytest.raises(LLMFailed):
        await call_llm([])


async def test_no_choices_maps_to_502(api_key, fake_completion):
    fake_completion(SimpleNamespace(choices=[]))
    with pytest.raises(LLMFailed):
        await call_llm([])


def test_mock_flag(monkeypatch):
    monkeypatch.setenv("LLM_MOCK", "TRUE")
    assert client.mock_enabled()
    monkeypatch.setenv("LLM_MOCK", "false")
    assert not client.mock_enabled()
    monkeypatch.delenv("LLM_MOCK")
    assert not client.mock_enabled()
