# backend/app/services/portfolio.py
"""The single write path for cash, positions, trades, the watchlist, reset and snapshots.

PLAN.md §7-8. Every mutation takes one asyncio.Lock, reads prices from the cache on the
event loop, runs one database unit of work on a worker thread (asyncio.to_thread, BEGIN
IMMEDIATE), then re-syncs the market source to watchlist ∪ positions back on the loop.
Market source methods are never called from a worker thread: the simulator has no lock.
"""

import asyncio
import math
from decimal import Decimal

from app.database import read_transaction, transaction, utc_now_iso
from app.errors import TradeRejected
from app.market import MarketDataSource, PriceCache
from app.services import trading
from app.services.pricing import sync_priced_tickers
from app.services.trading import Side, TradeResult
from app.services.valuation import PortfolioView, PositionRow, read_holdings, value_portfolio


def _trade_unit(ticker: str, side: Side, quantity: Decimal, fill: Decimal) -> TradeResult:
    """One trade in one BEGIN IMMEDIATE transaction. Runs on a worker thread."""
    with transaction() as conn:
        return trading.apply_trade(conn, ticker, side, quantity, fill, utc_now_iso())


def _holdings_unit() -> tuple[float, list[PositionRow]]:
    """Cash and positions from one read snapshot. Runs on a worker thread."""
    with read_transaction() as conn:
        return read_holdings(conn)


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

    async def get_portfolio(self) -> PortfolioView:
        """Cash, positions and live valuation (PLAN.md §8).

        Takes no lock: the read transaction gives one consistent snapshot, so a trade
        committing meanwhile never pairs post-trade cash with pre-trade positions.
        """
        cash, rows = await asyncio.to_thread(_holdings_unit)
        return value_portfolio(cash, rows, self._price_map())

    def _price_map(self) -> dict[str, float]:
        """Ticker to cent-rounded cached price, the value SSE shows. Omits tickers with no
        usable price, the same rule as a trade fill."""
        prices: dict[str, float] = {}
        for ticker, update in self._cache.get_all().items():
            price = round(update.price, 2)
            if math.isfinite(price) and price > 0:
                prices[ticker] = price
        return prices

    async def _sync_priced_tickers(self) -> None:
        """Price exactly watchlist ∪ open positions. Call after every committed mutation."""
        await sync_priced_tickers(self._source)
