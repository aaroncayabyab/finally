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

from app.database import (
    DEFAULT_USER,
    get_watchlist_tickers,
    read_transaction,
    transaction,
    utc_now_iso,
)
from app.errors import NotOnWatchlist, TradeRejected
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


def _add_watch_unit(ticker: str) -> None:
    """Watch a ticker; already watched is a no-op (PLAN.md §8). Runs on a worker thread."""
    with transaction() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
            (DEFAULT_USER, ticker, utc_now_iso()),
        )


def _remove_watch_unit(ticker: str) -> bool:
    """Stop watching a ticker. True when a row was deleted. Runs on a worker thread."""
    with transaction() as conn:
        cursor = conn.execute(
            "DELETE FROM watchlist WHERE user_id = ? AND ticker = ?", (DEFAULT_USER, ticker)
        )
        return cursor.rowcount == 1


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

    async def get_watchlist(self) -> list[dict[str, object]]:
        """Every watched ticker with its latest prices, in watchlist order (PLAN.md §8).

        The ticker list is read once, then every price comes from the cache on the loop, so
        a concurrent add or remove shows in full or not at all.
        """
        tickers = await asyncio.to_thread(get_watchlist_tickers)
        return [self._entry(ticker) for ticker in tickers]

    async def add_to_watchlist(self, ticker: str) -> dict[str, object]:
        """Watch a normalized ticker and start pricing it; return its entry.

        The simulator prices it before this returns. Massive leaves the prices null until
        its next successful poll. There is no size cap (locked decision for this phase).
        """
        async with self._lock:
            await asyncio.to_thread(_add_watch_unit, ticker)
            await self._sync_priced_tickers()
            return self._entry(ticker)

    async def remove_from_watchlist(self, ticker: str) -> None:
        """Stop watching a normalized ticker. A held ticker stays priced (watchlist ∪
        positions). Raises NotOnWatchlist when it was not watched."""
        async with self._lock:
            if not await asyncio.to_thread(_remove_watch_unit, ticker):
                raise NotOnWatchlist(f"{ticker} is not on the watchlist")
            await self._sync_priced_tickers()

    def _entry(self, ticker: str) -> dict[str, object]:
        """One watchlist item: the cache entry's prices rounded like SSE, or all null."""
        update = self._cache.get(ticker)
        if update is None:
            return {
                "ticker": ticker,
                "price": None,
                "previous_price": None,
                "reference_price": None,
            }
        return {
            "ticker": ticker,
            "price": round(update.price, 2),
            "previous_price": round(update.previous_price, 2),
            "reference_price": round(update.reference_price, 2),
        }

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
