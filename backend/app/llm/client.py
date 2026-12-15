"""The LLM call: LiteLLM -> OpenAI with structured outputs (PLAN.md §9)."""

import logging
import os

# Use LiteLLM's bundled model map instead of fetching it from GitHub at import time.
os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")

import litellm  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from app.llm.schema import ChatResponse  # noqa: E402

logger = logging.getLogger(__name__)

MODEL = "openai/gpt-6-luna"
REASONING_EFFORT = "low"
TIMEOUT_SECONDS = 30


class LLMError(Exception):
    """Base class; carries the HTTP status the chat route returns."""

    status_code = 502


class LLMUnavailable(LLMError):
    status_code = 503


class LLMFailed(LLMError):
    status_code = 502


class LLMTimeout(LLMError):
    status_code = 504


def mock_enabled() -> bool:
    return os.environ.get("LLM_MOCK", "").strip().lower() == "true"


def api_key_configured() -> bool:
    return bool(os.environ.get("OPENAI_API_KEY", "").strip())


async def call_llm(messages: list[dict]) -> ChatResponse:
    """Ask the model for a ChatResponse. Raises LLMUnavailable, LLMTimeout or LLMFailed."""
    if not api_key_configured():
        raise LLMUnavailable("AI chat is unavailable: OPENAI_API_KEY is not set")
    try:
        response = await litellm.acompletion(
            model=MODEL,
            messages=messages,
            response_format=ChatResponse,
            reasoning_effort=REASONING_EFFORT,
            timeout=TIMEOUT_SECONDS,
            max_retries=0,
        )
    except (litellm.Timeout, TimeoutError) as exc:
        logger.warning("LLM call timed out: %s", exc)
        raise LLMTimeout("The AI assistant timed out. Please try again.") from exc
    except Exception as exc:
        logger.warning("LLM call failed: %s: %s", type(exc).__name__, exc)
        raise LLMFailed("The AI assistant request failed. Please try again.") from exc

    try:
        content = response.choices[0].message.content
    except (AttributeError, IndexError, TypeError) as exc:
        raise LLMFailed("The AI assistant returned an empty response.") from exc
    return parse_response(content)


def parse_response(content: str | None) -> ChatResponse:
    """Validate the model's JSON against the schema; malformed output raises LLMFailed."""
    if not content:
        raise LLMFailed("The AI assistant returned an empty response.")
    try:
        return ChatResponse.model_validate_json(content)
    except ValidationError as exc:
        logger.warning("Malformed LLM output: %s", exc)
        raise LLMFailed("The AI assistant returned a malformed response.") from exc
