# backend/app/errors.py
"""Domain errors raised by the services and mapped to HTTP codes by the API layer (PLAN.md §8)."""

# Fixed, human-readable details for the chat errors (PLAN.md §8 error table, 03-UI-SPEC
# Copywriting Contract). Exception text from a library never becomes a detail.
UNAVAILABLE_DETAIL = (
    "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. "
    "Everything else works without it."
)
FAILED_DETAIL = "The AI assistant couldn't respond. Nothing was executed. Try again."
TIMEOUT_DETAIL = "The AI assistant took too long to respond. Nothing was executed. Try again."
BUSY_DETAIL = "Another message is still being processed. Try again in a moment."


class TradeRejected(ValueError):
    """A trade that breaks a trade rule: insufficient cash, insufficient shares or no cached
    price (PLAN.md §8). The API layer maps it to HTTP 400."""


class NotOnWatchlist(LookupError):
    """Removing a ticker that is not on the watchlist (PLAN.md §8). The API layer maps it to
    HTTP 404."""


class LLMUnavailable(RuntimeError):
    """Chat requested without OPENAI_API_KEY and without LLM_MOCK=true (PLAN.md §8, CHAT-06).
    The API layer maps it to HTTP 503."""

    def __init__(self, detail: str = UNAVAILABLE_DETAIL) -> None:
        super().__init__(detail)


class LLMFailed(RuntimeError):
    """The LLM call failed or returned malformed output (PLAN.md §8, CHAT-06). Nothing was
    executed or stored. The API layer maps it to HTTP 502."""

    def __init__(self, detail: str = FAILED_DETAIL) -> None:
        super().__init__(detail)


class LLMTimeout(RuntimeError):
    """The LLM call timed out (PLAN.md §8, CHAT-06). Nothing was executed or stored. The API
    layer maps it to HTTP 504."""

    def __init__(self, detail: str = TIMEOUT_DETAIL) -> None:
        super().__init__(detail)


class ChatBusy(RuntimeError):
    """A chat message arrived while another was still being processed (CHAT-09). Rejected
    rather than queued, so a double submit never executes twice. The API layer maps it to
    HTTP 409."""

    def __init__(self, detail: str = BUSY_DETAIL) -> None:
        super().__init__(detail)
