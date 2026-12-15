# backend/app/errors.py
"""Domain errors raised by the services and mapped to HTTP codes by the API layer (PLAN.md §8)."""


class TradeRejected(ValueError):
    """A trade that breaks a trade rule: insufficient cash, insufficient shares or no cached
    price (PLAN.md §8). The API layer maps it to HTTP 400."""


class NotOnWatchlist(LookupError):
    """Removing a ticker that is not on the watchlist (PLAN.md §8). The API layer maps it to
    HTTP 404."""
