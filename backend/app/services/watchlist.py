"""Watchlist reads and changes, keeping the priced ticker set in sync (PLAN.md §6, §8)."""

from app.database import add_watchlist, get_watchlist_tickers, remove_watchlist
from app.market import MarketDataSource, PriceCache, normalize_ticker
from app.services.pricing import sync_priced_tickers

__all__ = [
    "NotOnWatchlist",
    "add_to_watchlist",
    "remove_from_watchlist",
    "watchlist_item",
    "watchlist_view",
]


class NotOnWatchlist(LookupError):
    """Removing a ticker that is not watched. The API maps it to 404."""


def _r(value: float | None) -> float | None:
    return round(value, 2) if value is not None else None


def watchlist_item(ticker: str, cache: PriceCache) -> dict:
    """One watchlist entry; price fields are None while the ticker has no cached price."""
    entry = cache.get(ticker)
    return {
        "ticker": ticker,
        "price": _r(entry.price) if entry else None,
        "previous_price": _r(entry.previous_price) if entry else None,
        "reference_price": _r(entry.reference_price) if entry else None,
    }


def watchlist_view(cache: PriceCache) -> dict:
    """The GET /api/watchlist response."""
    return {"tickers": [watchlist_item(t, cache) for t in get_watchlist_tickers()]}


async def add_to_watchlist(ticker: str, cache: PriceCache, source: MarketDataSource) -> dict:
    """Watch a ticker (a no-op if already watched) and start pricing it.

    Raises InvalidTickerError (422) for a malformed ticker.
    """
    norm = normalize_ticker(ticker)
    add_watchlist(norm)
    await source.add_ticker(norm)  # no-op if already priced
    return watchlist_item(norm, cache)


async def remove_from_watchlist(ticker: str, source: MarketDataSource) -> None:
    """Stop watching a ticker; it stays priced while a position is held.

    Raises InvalidTickerError (422) for a malformed ticker and NotOnWatchlist (404).
    """
    norm = normalize_ticker(ticker)
    if not remove_watchlist(norm):
        raise NotOnWatchlist(f"{norm} is not on the watchlist")
    await sync_priced_tickers(source)
