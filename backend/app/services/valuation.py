# backend/app/services/valuation.py
"""Portfolio valuation from cash, positions and cached prices (PLAN.md §8). Values derived from
a missing price are null, never 0.

A functional core: no cache, no clock and no commit. The caller reads holdings inside a
transaction and supplies prices already rounded to cents, so every value here matches what the
SSE stream showed. Arithmetic is Decimal; floats appear only in the output. Each position is
valued from the same 4 dp quantity and avg_cost it reports, so a client recomputing from the
body (the browser's derivePortfolio) gets the same cents (review WR-04).
"""

import sqlite3
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from app.database import DEFAULT_USER
from app.services.trading import CENT, Q4


@dataclass(frozen=True, slots=True)
class PositionRow:
    """One stored position: ticker, quantity and weighted average cost."""

    ticker: str
    quantity: float
    avg_cost: float


@dataclass(frozen=True, slots=True)
class PortfolioView:
    """The GET /api/portfolio body. Totals are None when any position has no price."""

    cash_balance: float
    total_value: float | None
    unrealized_pnl: float | None
    positions: tuple[dict[str, object], ...]

    def to_dict(self) -> dict[str, object]:
        """The GET /api/portfolio response of PLAN.md §8."""
        return {
            "cash_balance": self.cash_balance,
            "total_value": self.total_value,
            "unrealized_pnl": self.unrealized_pnl,
            "positions": [dict(p) for p in self.positions],
        }


def _dec(value: float) -> Decimal:
    """A float as the Decimal of its shortest repr, so 192.5 is exactly 192.5."""
    return Decimal(str(value))


def _money(value: Decimal) -> Decimal:
    return value.quantize(CENT, ROUND_HALF_UP)


def _value_position(
    row: PositionRow, price: float | None
) -> tuple[dict[str, object], Decimal | None, Decimal | None]:
    """The wire entry for one position, plus its market value and P&L (None when unpriced).

    The position is valued from the same 4 dp quantity and avg_cost the entry reports, so any
    client recomputing from the body gets these cents (review WR-04). The stored average keeps
    full precision in trading.py and only feeds the next buy's weighted average.
    """
    quantity = _dec(row.quantity).quantize(Q4, ROUND_HALF_UP)
    avg_cost = _dec(row.avg_cost).quantize(Q4, ROUND_HALF_UP)
    entry: dict[str, object] = {
        "ticker": row.ticker,
        "quantity": float(quantity),
        "avg_cost": float(avg_cost),
        "current_price": None,
        "market_value": None,
        "unrealized_pnl": None,
        "unrealized_pnl_percent": None,
    }
    if price is None:
        return entry, None, None
    current = _dec(price)
    market_value = _money(quantity * current)
    # Both sides in cents, so a position priced at its average cost always shows 0.00.
    pnl = market_value - _money(quantity * avg_cost)
    percent = _money((current - avg_cost) / avg_cost * 100) if avg_cost else None
    entry.update(
        current_price=float(current),
        market_value=float(market_value),
        unrealized_pnl=float(pnl),
        unrealized_pnl_percent=float(percent) if percent is not None else None,
    )
    return entry, market_value, pnl


def value_portfolio(
    cash: float, positions: Sequence[PositionRow], prices: Mapping[str, float]
) -> PortfolioView:
    """Value every position at its cached price and total the account.

    `prices` maps ticker to a cent-rounded, positive price; a ticker missing from it is
    unpriced. An unpriced position keeps its quantity and average cost but its four
    price-derived fields are None, and so are the portfolio's total_value and unrealized_pnl
    (a partial total would understate the account). With no positions the total is the cash.
    """
    cash_dec = _dec(cash)
    total: Decimal | None = cash_dec
    pnl_total: Decimal | None = Decimal(0)
    entries: list[dict[str, object]] = []
    for row in sorted(positions, key=lambda r: r.ticker):
        entry, market_value, pnl = _value_position(row, prices.get(row.ticker))
        entries.append(entry)
        if market_value is None or pnl is None:
            total = pnl_total = None
        elif total is not None and pnl_total is not None:
            total += market_value
            pnl_total += pnl
    return PortfolioView(
        cash_balance=float(_money(cash_dec)),
        total_value=float(_money(total)) if total is not None else None,
        unrealized_pnl=float(_money(pnl_total)) if pnl_total is not None else None,
        positions=tuple(entries),
    )


def read_holdings(
    conn: sqlite3.Connection, *, user_id: str = DEFAULT_USER
) -> tuple[float, list[PositionRow]]:
    """Cash and every position, read on the caller's connection.

    Run it inside read_transaction() (or a write transaction) on a worker thread, so the cash
    and the positions come from one consistent snapshot.
    """
    profile = conn.execute(
        "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
    ).fetchone()
    if profile is None:
        raise RuntimeError(f"No user profile for {user_id!r}")
    rows = conn.execute(
        "SELECT ticker, quantity, avg_cost FROM positions WHERE user_id = ? ORDER BY ticker",
        (user_id,),
    ).fetchall()
    positions = [PositionRow(r["ticker"], r["quantity"], r["avg_cost"]) for r in rows]
    return profile["cash_balance"], positions
