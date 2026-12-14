"""Keeps the priced ticker set equal to watchlist ∪ open positions (PLAN.md §6)."""

from app.database import get_position_tickers, get_watchlist_tickers
from app.market import MarketDataSource


def priced_tickers() -> set[str]:
    """The tickers that must be priced: the watchlist plus every open position."""
    return set(get_watchlist_tickers()) | set(get_position_tickers())


async def sync_priced_tickers(source: MarketDataSource) -> None:
    """Price exactly the union of the watchlist and open positions.

    Call after the database change commits: watchlist removal (API or chat), a sell
    that closes a position, and reset. A watchlist add can call source.add_ticker()
    directly; a buy needs nothing, since the ticker is already priced.
    """
    await source.set_tickers(priced_tickers())
