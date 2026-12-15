# backend/app/services/portfolio.py
"""The single write path for cash, positions, trades, the watchlist, reset and snapshots.

PLAN.md §7-8. Every mutation takes one asyncio.Lock, reads prices from the cache on the
event loop, runs one database unit of work on a worker thread (asyncio.to_thread, BEGIN
IMMEDIATE), then re-syncs the market source to watchlist ∪ positions back on the loop.
Market source methods are never called from a worker thread: the simulator has no lock.
"""

import asyncio
import logging
import math
import sqlite3
import time
from collections.abc import Mapping
from decimal import Decimal

from app.database import (
    DEFAULT_USER,
    get_watchlist_tickers,
    read_transaction,
    seed_defaults,
    transaction,
    utc_now_iso,
)
from app.errors import NotOnWatchlist, TradeRejected
from app.market import MarketDataSource, PriceCache
from app.services import trading
from app.services.pricing import sync_priced_tickers
from app.services.snapshots import SnapshotRow, downsample_by_time, keep_ids
from app.services.trading import Side, TradeResult
from app.services.valuation import PortfolioView, PositionRow, read_holdings, value_portfolio

log = logging.getLogger(__name__)

# --- snapshots ---


def _record_snapshot(
    conn: sqlite3.Connection,
    prices: Mapping[str, float],
    now: str,
    *,
    user_id: str = DEFAULT_USER,
) -> bool:
    """Value the account on the caller's connection and store one snapshot at `now`.

    The total is the one GET /api/portfolio reports for the same prices. When any held
    ticker is missing from `prices` the total is unknown, so nothing is written and the
    result is False (SNAP-02, an approved deviation: PLAN.md §7 is silent). A partial total
    would draw a false drop on the P&L chart.
    """
    cash, rows = read_holdings(conn, user_id=user_id)
    view = value_portfolio(cash, rows, prices)
    if view.total_value is None:
        return False
    conn.execute(
        "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) VALUES (?, ?, ?)",
        (user_id, view.total_value, now),
    )
    return True


def _snapshot_unit(prices: Mapping[str, float]) -> bool:
    """One periodic snapshot in its own transaction. Runs on a worker thread."""
    with transaction() as conn:
        return _record_snapshot(conn, prices, utc_now_iso())


def _cleanup_unit(now: float) -> int:
    """Delete the snapshots keep_ids drops, in one transaction; return how many (PLAN.md §7).

    Touches portfolio_snapshots only; the trades table is never thinned. Runs on a worker
    thread.
    """
    with transaction() as conn:
        rows = [
            SnapshotRow(r["id"], r["recorded_at"], r["total_value"])
            for r in conn.execute(
                "SELECT id, recorded_at, total_value FROM portfolio_snapshots WHERE user_id = ?",
                (DEFAULT_USER,),
            )
        ]
        keep = keep_ids(rows, now)
        doomed = [(row.id,) for row in rows if row.id not in keep]
        conn.executemany("DELETE FROM portfolio_snapshots WHERE id = ?", doomed)
        return len(doomed)


def _history_unit() -> list[SnapshotRow]:
    """Every snapshot, oldest first, from one read snapshot. Runs on a worker thread.

    One read transaction, so a cleanup committing meanwhile yields the old or the new set,
    never a mix.
    """
    with read_transaction() as conn:
        rows = conn.execute(
            "SELECT id, recorded_at, total_value FROM portfolio_snapshots "
            "WHERE user_id = ? ORDER BY recorded_at, id",
            (DEFAULT_USER,),
        ).fetchall()
    return [SnapshotRow(r["id"], r["recorded_at"], r["total_value"]) for r in rows]


# --- reset ---

# Child tables first, then the watchlist; users_profile is restored by seed_defaults.
_RESET_TABLES = ("positions", "trades", "portfolio_snapshots", "chat_messages", "watchlist")


def _reset_unit(now: str) -> None:
    """Restore the seeded account in one BEGIN IMMEDIATE transaction (PLAN.md §8 Reset Rules).

    Clears positions, trades, snapshots, chat history and the watchlist, restores $10,000
    and the default watchlist in PLAN.md order, then records one starting snapshot. Runs on
    a worker thread.
    """
    with transaction() as conn:
        for table in _RESET_TABLES:  # fixed names, never user input
            conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (DEFAULT_USER,))
        seed_defaults(conn, now)
        _record_snapshot(conn, {}, now)  # no positions remain, so the total is the cash


# --- trades ---


def _trade_unit(
    ticker: str, side: Side, quantity: Decimal, fill: Decimal, prices: Mapping[str, float]
) -> TradeResult:
    """One trade and its snapshot in one BEGIN IMMEDIATE transaction (PLAN.md §7).

    The snapshot shares the trade's executed_at. Runs on a worker thread.
    """
    with transaction() as conn:
        result = trading.apply_trade(conn, ticker, side, quantity, fill, utc_now_iso())
        _record_snapshot(conn, prices, result.executed_at)
        return result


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
        of "buy" or "sell" and a positive quantity of at most MAX_QUANTITY with at most 4
        decimal places. Raises TradeRejected when there is no usable cached price, or not
        enough cash or shares. apply_trade enforces MAX_QUANTITY again as TradeRejected, so a
        caller that skips TradeRequest (the Phase 3 chat executor) gets a per-trade rejection
        rather than a Decimal error.
        """
        async with self._lock:
            entry = self._cache.get(ticker)
            # The same expression as PriceUpdate.to_dict(): the fill is what SSE showed.
            fill = Decimal(str(round(entry.price, 2))) if entry is not None else None
            if fill is None or not fill.is_finite() or fill <= 0:
                raise TradeRejected(f"No price available for {ticker}")
            prices = self._price_map()  # the same cache state as the fill, for the snapshot
            result = await asyncio.to_thread(_trade_unit, ticker, side, quantity, fill, prices)
            await self._sync_priced_tickers()
            return result

    async def record_snapshot(self) -> bool:
        """Store the account's total value now; False when a holding is unpriced.

        Run every 60 seconds by the lifespan (PLAN.md §7). It takes the trade lock, so a
        snapshot never interleaves with a trade and ids increase with recorded_at.
        """
        async with self._lock:
            prices = self._price_map()
            return await asyncio.to_thread(_snapshot_unit, prices)

    async def reset(self) -> PortfolioView:
        """Restore $10,000 cash and the default watchlist; return the GET /api/portfolio view.

        Holds the trade lock for the whole unit, so a trade sent at the same moment lands
        entirely before the reset (and is wiped) or entirely after it. Market data keeps
        running from the current source (PLAN.md §8 Reset Rules).
        """
        async with self._lock:
            await asyncio.to_thread(_reset_unit, utc_now_iso())
            await self._sync_priced_tickers()
            return await self.get_portfolio()  # inside the lock: exactly the reset state

    async def get_history(self) -> list[dict[str, object]]:
        """At most 500 snapshots, oldest first, spaced evenly by time (PLAN.md §8)."""
        rows = await asyncio.to_thread(_history_unit)
        return [
            {"total_value": row.total_value, "recorded_at": row.recorded_at}
            for row in downsample_by_time(rows)
        ]

    async def cleanup_snapshots(self, now: float | None = None) -> int:
        """Thin old snapshots by age tier; return the number deleted (PLAN.md §7).

        Run at startup and hourly by the lifespan. `now` is epoch seconds, the current time
        by default; tests pass a fixed value. Running it twice deletes nothing the second time.
        """
        async with self._lock:
            count = await asyncio.to_thread(_cleanup_unit, now if now is not None else time.time())
        if count:
            log.info("Snapshot cleanup removed %d rows", count)
        return count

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
