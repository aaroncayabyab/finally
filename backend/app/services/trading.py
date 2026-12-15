# backend/app/services/trading.py
"""Trade rules on an open transaction: cash and share checks, average cost, fills (PLAN.md §8).

A functional core: no clock and no commit. The caller opens the transaction (BEGIN IMMEDIATE),
passes the fill price and the timestamp, and commits. Money and quantities are Decimal here;
floats appear only at the storage and JSON edge.
"""

import sqlite3
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.database import DEFAULT_USER
from app.errors import TradeRejected

Side = Literal["buy", "sell"]

Q4 = Decimal("0.0001")  # quantities: at most 4 decimal places
CENT = Decimal("0.01")  # money
DUST = Decimal("0.00005")  # a position below this is closed (float tolerance, PLAN.md §8)

# The largest quantity one order may carry (CR-01). $10,000 buys at most 1,000,000 shares at
# the smallest $0.01 fill, so this is far above anything the account can buy or hold. It also
# keeps quantity × fill inside Decimal's default 28-digit context: 1e9 × $1,000,000.00 needs
# 18 digits at cent resolution. An int, so Pydantic's `le` and the Decimal comparison are exact.
MAX_QUANTITY = 1_000_000_000


@dataclass(frozen=True, slots=True)
class TradeResult:
    ticker: str
    side: Side
    quantity: Decimal
    price: Decimal
    executed_at: str
    cash_balance: Decimal  # after the trade

    def to_dict(self) -> dict[str, object]:
        """The POST /api/portfolio/trade response of PLAN.md §8."""
        return {
            "ticker": self.ticker,
            "side": self.side,
            "quantity": float(self.quantity),
            "price": float(self.price),
            "executed_at": self.executed_at,
            "cash_balance": float(self.cash_balance),
        }


def _dec(value: float) -> Decimal:
    """A stored REAL as Decimal. The shortest repr round-trips exactly for 2-dp and 4-dp values."""
    return Decimal(str(value))


def apply_trade(
    conn: sqlite3.Connection,
    ticker: str,
    side: Side,
    quantity: Decimal,
    fill: Decimal,
    now: str,
    *,
    user_id: str = DEFAULT_USER,
) -> TradeResult:
    """Check and apply one market order filled at `fill`, inside the caller's transaction.

    Buys update the weighted average cost; sells leave it unchanged. A position whose
    quantity falls below DUST is deleted. Raises TradeRejected for insufficient cash or
    shares, leaving the transaction for the caller to roll back.

    A quantity above MAX_QUANTITY is rejected the same way (insufficient cash for a buy,
    insufficient shares for a sell) before the account is read or any arithmetic runs: the
    cent-rounded amount is computed before the side branch and would otherwise overflow the
    default Decimal context.
    """
    if quantity > MAX_QUANTITY:
        raise TradeRejected("Insufficient cash" if side == "buy" else "Insufficient shares")
    profile = conn.execute(
        "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
    ).fetchone()
    if profile is None:
        raise RuntimeError(f"No user profile for {user_id!r}")
    cash = _dec(profile["cash_balance"])
    row = conn.execute(
        "SELECT quantity, avg_cost FROM positions WHERE user_id = ? AND ticker = ?",
        (user_id, ticker),
    ).fetchone()
    held = _dec(row["quantity"]) if row else Decimal(0)
    old_avg = _dec(row["avg_cost"]) if row else Decimal(0)
    amount = (quantity * fill).quantize(CENT, ROUND_HALF_UP)

    if side == "buy":
        if amount > cash:
            raise TradeRejected("Insufficient cash")
        new_qty = (held + quantity).quantize(Q4)
        new_avg = (held * old_avg + quantity * fill) / new_qty
        cash -= amount
    else:
        if quantity > held:
            raise TradeRejected("Insufficient shares")
        new_qty = (held - quantity).quantize(Q4)
        new_avg = old_avg
        cash += amount

    conn.execute("UPDATE users_profile SET cash_balance = ? WHERE id = ?", (float(cash), user_id))
    if new_qty < DUST:
        conn.execute("DELETE FROM positions WHERE user_id = ? AND ticker = ?", (user_id, ticker))
    else:
        conn.execute(
            "INSERT INTO positions (user_id, ticker, quantity, avg_cost, updated_at) "
            "VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(user_id, ticker) DO UPDATE SET quantity = excluded.quantity, "
            "avg_cost = excluded.avg_cost, updated_at = excluded.updated_at",
            (user_id, ticker, float(new_qty), float(new_avg), now),
        )
    conn.execute(
        "INSERT INTO trades (user_id, ticker, side, quantity, price, executed_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, ticker, side, float(quantity), float(fill), now),
    )
    return TradeResult(
        ticker=ticker,
        side=side,
        quantity=quantity,
        price=fill,
        executed_at=now,
        cash_balance=cash,
    )
