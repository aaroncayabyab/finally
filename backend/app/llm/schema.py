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

__all__ = ["LLMReply", "LLMTrade", "LLMWatchlistChange"]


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
