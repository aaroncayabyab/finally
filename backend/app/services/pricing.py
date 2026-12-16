"""Keeps the priced ticker set equal to watchlist ∪ open positions (PLAN.md §6)."""

import asyncio

from app.database import get_position_tickers, get_watchlist_tickers
from app.market import MarketDataSource


def priced_tickers() -> set[str]:
    """The tickers that must be priced: the watchlist plus every open position."""
    return set(get_watchlist_tickers()) | set(get_position_tickers())


async def sync_priced_tickers(source: MarketDataSource) -> None:
    """Price exactly the union of the watchlist and open positions.

    Call after the database change commits: a watchlist add or removal, a trade, and reset.
    The database read runs on a worker thread so it never blocks the event loop; the source
    call stays on the loop, since market sources are not thread-safe.
    """
    await source.set_tickers(await asyncio.to_thread(priced_tickers))
