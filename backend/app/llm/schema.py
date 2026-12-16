# backend/app/llm/schema.py
"""The structured reply the LLM returns: message, trades and watchlist changes (PLAN.md §9).

Strict on shape, loose on values. Every field is required and no extra key is allowed, so
the strict JSON schema OpenAI needs comes from these models. Value rules (ticker format,
quantity > 0 with 4 decimals) are not checked here: the chat executor applies them per
action with TradeRequest and normalize_ticker, so one bad value fails one action, not the
whole reply.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict

__all__ = ["LLMReply", "LLMTrade", "LLMWatchlistChange", "response_format"]


class LLMTrade(BaseModel):
    """One market order the assistant asks to execute."""

    model_config = ConfigDict(extra="forbid")

    ticker: str
    side: Literal["buy", "sell"]
    quantity: float


class LLMWatchlistChange(BaseModel):
    """One watchlist add or remove the assistant asks for."""

    model_config = ConfigDict(extra="forbid")

    ticker: str
    action: Literal["add", "remove"]


class LLMReply(BaseModel):
    """The whole reply: the text shown to the user and the actions, possibly empty."""

    model_config = ConfigDict(extra="forbid")

    message: str
    trades: list[LLMTrade]
    watchlist_changes: list[LLMWatchlistChange]


def response_format() -> dict[str, object]:
    """The strict structured-output request for the model, built from LLMReply (CHAT-02).

    The schema the model is asked for and the class that parses its reply are one source of
    truth, so they cannot drift apart. No maxItems: the per-reply caps are stated in the
    system prompt and applied by the executor, so a longer list is never silently cut.
    """
    return {
        "type": "json_schema",
        "json_schema": {
            "name": "finally_reply",
            "strict": True,
            "schema": LLMReply.model_json_schema(),
        },
    }
