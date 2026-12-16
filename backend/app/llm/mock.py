# backend/app/llm/mock.py
"""Deterministic replies for LLM_MOCK=true (PLAN.md §9 LLM Mock Mode).

The reply goes through the same plan, execute and store path as a real model's reply.
"""

from app.llm.schema import LLMReply, LLMTrade, LLMWatchlistChange

__all__ = ["MockLLMClient"]

# PLAN.md §9 table, in table order. The first row whose keyword appears in the user's
# message, case-insensitively, wins.
_ROWS: tuple[tuple[str, LLMReply], ...] = (
    (
        "buy",
        LLMReply(
            message="Buying 1 share of AAPL.",
            trades=[LLMTrade(ticker="AAPL", side="buy", quantity=1)],
            watchlist_changes=[],
        ),
    ),
    (
        "sell",
        LLMReply(
            message="Selling 1 share of AAPL.",
            trades=[LLMTrade(ticker="AAPL", side="sell", quantity=1)],
            watchlist_changes=[],
        ),
    ),
    (
        "add",
        LLMReply(
            message="Adding PYPL to your watchlist.",
            trades=[],
            watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="add")],
        ),
    ),
    (
        "remove",
        LLMReply(
            message="Removing PYPL from your watchlist.",
            trades=[],
            watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="remove")],
        ),
    ),
)
_DEFAULT = LLMReply(message="This is a mock response.", trades=[], watchlist_changes=[])


class MockLLMClient:
    """Answers from PLAN.md's keyword table. Needs no API key and makes no network call."""

    def ensure_available(self) -> None:
        """Always available."""

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        """Match the newest message (the user's, always last) against the table."""
        text = messages[-1]["content"].lower()
        reply = next((reply for word, reply in _ROWS if word in text), _DEFAULT)
        return reply.model_copy(deep=True)  # callers can never mutate the table
