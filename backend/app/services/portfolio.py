# backend/app/services/portfolio.py
"""The single write path for cash, positions, trades, the watchlist, reset and snapshots.

PLAN.md §7-8. Every mutation takes one asyncio.Lock, reads prices from the cache on the
event loop, runs one database unit of work on a worker thread (asyncio.to_thread, BEGIN
IMMEDIATE), then re-syncs the market source to watchlist ∪ positions back on the loop.
Market source methods are never called from a worker thread: the simulator has no lock.
"""

import asyncio
from decimal import Decimal

from app.database import transaction, utc_now_iso
from app.errors import TradeRejected
from app.market import MarketDataSource, PriceCache
from app.services import trading
from app.services.pricing import priced_tickers
from app.services.trading import Side, TradeResult


def _trade_unit(ticker: str, side: Side, quantity: Decimal, fill: Decimal) -> TradeResult:
    """One trade in one BEGIN IMMEDIATE transaction. Runs on a worker thread."""
    with transaction() as conn:
        return trading.apply_trade(conn, ticker, side, quantity, fill, utc_now_iso())


class Portfolio:
    """Owns every write to the simulated account. Build it inside the lifespan, so its
    lock belongs to the running event loop."""

    def __init__(self, cache: PriceCache, source: MarketDataSource) -> None:
        self._cache = cache
        self._source = source
        self._lock = asyncio.Lock()

    async def trade(self, ticker: str, side: Side, quantity: Decimal) -> TradeResult:
        """Execute a market order at the cached price rounded to cents (PLAN.md §8).

        Callers pass input already validated by TradeRequest: a normalized ticker, a side
        of "buy" or "sell" and a positive quantity with at most 4 decimal places. Raises
        TradeRejected when there is no usable cached price, or not enough cash or shares.
        """
        async with self._lock:
            entry = self._cache.get(ticker)
            # The same expression as PriceUpdate.to_dict(): the fill is what SSE showed.
            fill = Decimal(str(round(entry.price, 2))) if entry is not None else None
            if fill is None or not fill.is_finite() or fill <= 0:
                raise TradeRejected(f"No price available for {ticker}")
            result = await asyncio.to_thread(_trade_unit, ticker, side, quantity, fill)
            await self._sync_priced_tickers()
            return result

    async def _sync_priced_tickers(self) -> None:
        """Price exactly watchlist ∪ open positions. Call after every committed mutation."""
        await self._source.set_tickers(await asyncio.to_thread(priced_tickers))
