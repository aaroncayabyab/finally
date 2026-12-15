"""Deterministic responses for LLM_MOCK=true (PLAN.md §9): first matching row wins."""

from app.llm.schema import ChatResponse, TradeRequest, WatchlistChange

_RULES: list[tuple[str, ChatResponse]] = [
    (
        "buy",
        ChatResponse(
            message="Buying 1 share of AAPL.",
            trades=[TradeRequest(ticker="AAPL", side="buy", quantity=1)],
            watchlist_changes=[],
        ),
    ),
    (
        "sell",
        ChatResponse(
            message="Selling 1 share of AAPL.",
            trades=[TradeRequest(ticker="AAPL", side="sell", quantity=1)],
            watchlist_changes=[],
        ),
    ),
    (
        "add",
        ChatResponse(
            message="Adding PYPL to your watchlist.",
            trades=[],
            watchlist_changes=[WatchlistChange(ticker="PYPL", action="add")],
        ),
    ),
    (
        "remove",
        ChatResponse(
            message="Removing PYPL from your watchlist.",
            trades=[],
            watchlist_changes=[WatchlistChange(ticker="PYPL", action="remove")],
        ),
    ),
]

_DEFAULT = ChatResponse(message="This is a mock response.", trades=[], watchlist_changes=[])


def mock_response(user_message: str) -> ChatResponse:
    text = user_message.lower()
    for keyword, response in _RULES:
        if keyword in text:
            return response.model_copy(deep=True)
    return _DEFAULT.model_copy(deep=True)
