# backend/app/llm/litellm_client.py
"""The real chat model: LiteLLM to OpenAI gpt-6-luna with strict structured output (PLAN.md §9).

One call per chat message, no retries, a 30 s timeout plus an outer ceiling, and every
failure mapped to LLMTimeout (504) or LLMFailed (502) so nothing is executed or stored
(CHAT-02, CHAT-06). litellm is imported in the constructor, at startup, never at module
import: mock and no-key startups never load it, and the first chat message is not slowed by
it. The key, the messages and the model's text are never logged.
"""

import asyncio
import logging
import os
from collections.abc import Awaitable, Callable
from typing import Any

from pydantic import ValidationError

from app.errors import LLMFailed, LLMTimeout
from app.llm.schema import LLMReply, response_format

__all__ = [
    "CEILING_MARGIN_SECONDS",
    "MODEL",
    "TIMEOUT_SECONDS",
    "LiteLLMClient",
    "parse_reply",
]

log = logging.getLogger(__name__)

MODEL = "openai/gpt-6-luna"
TIMEOUT_SECONDS = 30.0
# LiteLLM's 30 s timeout applies per phase of the HTTP exchange, not to the whole call, so an
# outer asyncio ceiling 5 s later bounds the total (RESEARCH Pattern 2).
CEILING_MARGIN_SECONDS = 5.0

Completion = Callable[..., Awaitable[Any]]


class LiteLLMClient:
    """The LLMClient used when OPENAI_API_KEY is set and LLM_MOCK is not true.

    `completion` replaces litellm.acompletion in tests, so no test reaches the network.
    """

    def __init__(
        self,
        api_key: str,
        *,
        completion: Completion | None = None,
        timeout: float = TIMEOUT_SECONDS,
        ceiling_margin: float = CEILING_MARGIN_SECONDS,
    ) -> None:
        # Both must be set before the first `import litellm`. PRODUCTION mode stops LiteLLM
        # loading a .env file into the process; the local cost map stops a remote fetch at
        # import (RESEARCH Pitfalls 5 and 7). setdefault keeps an explicit operator choice.
        os.environ.setdefault("LITELLM_MODE", "PRODUCTION")
        os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")
        import litellm  # lazy on purpose: see the module docstring

        self._litellm = litellm
        self._completion = completion or litellm.acompletion
        self._api_key = api_key
        self._timeout = timeout
        self._ceiling = timeout + ceiling_margin

    def ensure_available(self) -> None:
        """A key is configured, so chat is available; failures surface per call."""

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        """One model call, parsed into an LLMReply. Raises LLMTimeout or LLMFailed."""
        try:
            async with asyncio.timeout(self._ceiling):
                response = await self._completion(
                    model=MODEL,
                    messages=messages,
                    response_format=response_format(),
                    reasoning_effort="low",
                    timeout=self._timeout,
                    num_retries=0,  # LiteLLM's OpenAI handler otherwise retries twice
                    api_key=self._api_key,
                    # Never temperature, drop_params, stream or max_tokens (RESEARCH Pitfalls).
                )
        # litellm.Timeout subclasses APIConnectionError, so it must be caught first, or a
        # timeout would be reported as a 502 (RESEARCH Pitfall 1).
        except (self._litellm.Timeout, TimeoutError) as exc:
            raise LLMTimeout() from exc
        except Exception as exc:
            # The class name only: exception text can carry the request, the reply or the key.
            log.warning("LLM call failed: %s", type(exc).__name__)
            raise LLMFailed() from exc
        return parse_reply(response)


def parse_reply(response: object) -> LLMReply:
    """The structured reply from a completion response, or LLMFailed (502) when it is not one.

    A refusal, any finish reason other than "stop", missing content, invalid JSON and JSON
    that breaks the LLMReply schema are all malformed output (PLAN.md §8).
    """
    try:
        choice = response.choices[0]
        message = choice.message
        finish_reason = choice.finish_reason
        refusal = getattr(message, "refusal", None)
        content = message.content
    except (IndexError, AttributeError, TypeError) as exc:
        raise LLMFailed() from exc
    if refusal or finish_reason != "stop" or not isinstance(content, str):
        raise LLMFailed()
    try:
        return LLMReply.model_validate_json(content)
    except ValidationError as exc:
        raise LLMFailed() from exc
