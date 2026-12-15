"""Cash, positions, trades and watchlist repository functions (PLAN.md §7, §8 Trade Rules).

Plain SQL only: nothing here knows about prices, the cache or ticker validation.
"""

from pathlib import Path

from app.database import DEFAULT_USER, connect, transaction, utc_now_iso

QTY_EPSILON = 1e-9  # a position below this many shares is treated as closed
CASH_EPSILON = 1e-6  # float noise tolerated when spending the last of the cash


class TradeRejected(Exception):  # noqa: N818 - the name is the shared contract (TEAM.md)
    """A valid trade that cannot execute; str(exc) is a human-readable message."""


class InsufficientCash(TradeRejected):
    def __init__(self, needed: float, available: float):
        self.needed = needed
        self.available = available
        super().__init__("Insufficient cash")


class InsufficientShares(TradeRejected):
    def __init__(self, ticker: str, requested: float, held: float):
        self.ticker = ticker
        self.requested = requested
        self.held = held
        super().__init__("Insufficient shares")


def get_cash(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> float:
    with connect(db_path) as conn:
        row = conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
        ).fetchone()
    if row is None:
        raise LookupError(f"No user profile {user_id!r}")
    return row["cash_balance"]


def get_positions(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[dict]:
    """Open positions as dicts of ticker, quantity, avg_cost, sorted by ticker."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker, quantity, avg_cost FROM positions WHERE user_id = ? ORDER BY ticker",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def apply_trade(
    ticker: str,
    side: str,
    quantity: float,
    price: float,
    user_id: str = DEFAULT_USER,
    db_path: Path | None = None,
) -> dict:
    """Execute a market order at `price` in one transaction.

    Checks cash or shares, updates cash, upserts or deletes the position and appends to
    trades. Raises InsufficientCash / InsufficientShares (TradeRejected), changing nothing.
    Returns the POST /api/portfolio/trade response shape.
    """
    if side not in ("buy", "sell"):
        raise ValueError(f"Invalid side {side!r}")
    if not quantity > 0 or not price > 0:
        raise ValueError("Quantity and price must be greater than 0")

    now = utc_now_iso()
    with transaction(db_path) as conn:
        row = conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
        ).fetchone()
        if row is None:
            raise LookupError(f"No user profile {user_id!r}")
        cash = row["cash_balance"]
        pos = conn.execute(
            "SELECT quantity, avg_cost FROM positions WHERE user_id = ? AND ticker = ?",
            (user_id, ticker),
        ).fetchone()
        held = pos["quantity"] if pos else 0.0
        notional = quantity * price

        if side == "buy":
            if notional > cash + CASH_EPSILON:
                raise InsufficientCash(notional, cash)
            new_cash = max(cash - notional, 0.0)
            new_qty = held + quantity
            new_avg = ((held * pos["avg_cost"]) + notional) / new_qty if pos else price
        else:
            if quantity > held + QTY_EPSILON:
                raise InsufficientShares(ticker, quantity, held)
            new_cash = cash + notional
            new_qty = held - quantity
            new_avg = pos["avg_cost"]

        conn.execute(
            "UPDATE users_profile SET cash_balance = ? WHERE id = ?", (new_cash, user_id)
        )
        if new_qty < QTY_EPSILON:
            conn.execute(
                "DELETE FROM positions WHERE user_id = ? AND ticker = ?", (user_id, ticker)
            )
        else:
            conn.execute(
                "INSERT INTO positions (user_id, ticker, quantity, avg_cost, updated_at) "
                "VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT (user_id, ticker) DO UPDATE SET "
                "quantity = excluded.quantity, avg_cost = excluded.avg_cost, "
                "updated_at = excluded.updated_at",
                (user_id, ticker, new_qty, new_avg, now),
            )
        conn.execute(
            "INSERT INTO trades (user_id, ticker, side, quantity, price, executed_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, ticker, side, quantity, price, now),
        )

    return {
        "ticker": ticker,
        "side": side,
        "quantity": quantity,
        "price": price,
        "executed_at": now,
        "cash_balance": new_cash,
    }


def get_trades(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[dict]:
    """Trade log, oldest first."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker, side, quantity, price, executed_at FROM trades "
            "WHERE user_id = ? ORDER BY id",
            (user_id,),
        ).fetchall()
    return [dict(r) for r in rows]


def add_watchlist(ticker: str, user_id: str = DEFAULT_USER, db_path: Path | None = None) -> bool:
    """Add a ticker; False if it was already present (a no-op)."""
    with transaction(db_path) as conn:
        cur = conn.execute(
            "INSERT OR IGNORE INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
            (user_id, ticker, utc_now_iso()),
        )
    return cur.rowcount == 1


def remove_watchlist(ticker: str, user_id: str = DEFAULT_USER, db_path: Path | None = None) -> bool:
    """Remove a ticker; False if it was not on the watchlist."""
    with transaction(db_path) as conn:
        cur = conn.execute(
            "DELETE FROM watchlist WHERE user_id = ? AND ticker = ?", (user_id, ticker)
        )
    return cur.rowcount == 1
