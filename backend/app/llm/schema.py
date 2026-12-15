"""The structured output the model must return (PLAN.md §9).

Every field is required and no extra keys are allowed, as OpenAI strict structured
outputs demand. Values such as ticker format and quantity are not constrained here:
each action goes through the same validation as a manual one and fails on its own.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TradeRequest(_Strict):
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float


class WatchlistChange(_Strict):
    ticker: str
    action: Literal["add", "remove"]


class ChatResponse(_Strict):
    message: str
    trades: list[TradeRequest]
    watchlist_changes: list[WatchlistChange]
