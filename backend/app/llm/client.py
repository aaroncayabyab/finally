# backend/app/llm/client.py
"""The LLM client seam: one protocol, chosen once at startup (PLAN.md §5, §9).

Order: LLM_MOCK=true gives the mock; otherwise chat is unavailable and every request gets
503. The real model client is added between the two in a later plan. The key, the messages
and the user's text are never logged.
"""

import logging
import os
from typing import Protocol

from app.errors import UNAVAILABLE_DETAIL, LLMUnavailable
from app.llm.mock import MockLLMClient
from app.llm.schema import LLMReply

__all__ = ["UNAVAILABLE_DETAIL", "LLMClient", "UnavailableLLMClient", "create_llm_client"]

log = logging.getLogger(__name__)


class LLMClient(Protocol):
    """What the chat service needs from a model."""

    def ensure_available(self) -> None:
        """Raise LLMUnavailable when chat cannot work at all, before any other work."""
        ...

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        """Return the parsed structured reply. Raises LLMFailed or LLMTimeout."""
        ...


class UnavailableLLMClient:
    """Chat without OPENAI_API_KEY and without LLM_MOCK=true: every call is a 503."""

    def ensure_available(self) -> None:
        raise LLMUnavailable(UNAVAILABLE_DETAIL)

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        raise LLMUnavailable(UNAVAILABLE_DETAIL)


def create_llm_client() -> LLMClient:
    """Pick the chat client from the environment, once, at startup."""
    if os.environ.get("LLM_MOCK", "").strip().lower() == "true":
        log.info("Chat LLM: mock responses (LLM_MOCK=true)")
        return MockLLMClient()
    log.info("Chat LLM: unavailable (no OPENAI_API_KEY)")
    return UnavailableLLMClient()
