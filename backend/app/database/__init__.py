"""SQLite schema, seed data and connection helpers (PLAN.md §7).

The database lives at /app/db/finally.db in Docker (the finally-data volume) and at
<repo>/db/finally.db when the backend runs from a checkout.
"""

import os
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path

DEFAULT_USER = "default"
DEFAULT_CASH = 10000.0
DEFAULT_WATCHLIST = ("AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX")

_SCHEMA = Path(__file__).with_name("schema.sql")
_BACKEND_ROOT = Path(__file__).resolve().parents[2]  # /app in Docker, <repo>/backend locally


def _default_db_path() -> Path:
    """/app/db in Docker (the Dockerfile creates it); otherwise the repo's top-level db/."""
    in_place = _BACKEND_ROOT / "db"
    db_dir = in_place if in_place.is_dir() else _BACKEND_ROOT.parent / "db"
    return db_dir / "finally.db"


# FINALLY_DB_PATH overrides the location. Functions resolve `db_path or DB_PATH` at call time,
# so tests can monkeypatch DB_PATH.
DB_PATH: Path = (
    Path(os.environ["FINALLY_DB_PATH"]) if os.environ.get("FINALLY_DB_PATH") else _default_db_path()
)


def utc_now_iso() -> str:
    """ISO 8601 UTC with a Z suffix, to the second: 2026-12-11T15:30:00Z."""
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


@contextmanager
def connect(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    """A connection that commits on success and rolls back on error, then closes."""
    with closing(sqlite3.connect(db_path or DB_PATH)) as conn:
        conn.row_factory = sqlite3.Row
        with conn:
            yield conn


@contextmanager
def transaction(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    """Like connect(), but takes the write lock up front (BEGIN IMMEDIATE), so overlapping
    read-check-write sequences (manual and AI trades) serialize instead of interleaving."""
    with closing(sqlite3.connect(db_path or DB_PATH, timeout=10)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN IMMEDIATE")
        try:
            yield conn
        except BaseException:
            conn.rollback()
            raise
        conn.commit()


def init_db(db_path: Path | None = None) -> None:
    """Create missing tables and seed the default user and watchlist. Safe at every startup."""
    path = Path(db_path or DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as conn:
        conn.execute("PRAGMA journal_mode=WAL")  # readers do not block the writer
        conn.executescript(_SCHEMA.read_text())
        has_user = conn.execute(
            "SELECT 1 FROM users_profile WHERE id = ?", (DEFAULT_USER,)
        ).fetchone()
        if not has_user:  # fresh database: seed once, never re-seed an emptied watchlist
            now = utc_now_iso()
            conn.execute(
                "INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?)",
                (DEFAULT_USER, DEFAULT_CASH, now),
            )
            conn.executemany(
                "INSERT OR IGNORE INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
                [(DEFAULT_USER, t, now) for t in DEFAULT_WATCHLIST],
            )


def get_watchlist_tickers(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[str]:
    """Watched tickers, oldest first."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, ticker", (user_id,)
        ).fetchall()
    return [r["ticker"] for r in rows]


def get_position_tickers(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[str]:
    """Tickers with an open position."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM positions WHERE user_id = ? ORDER BY ticker", (user_id,)
        ).fetchall()
    return [r["ticker"] for r in rows]


# Repository functions (TEAM.md "database -> provides"). Imported last: they use the helpers above.
from app.database.chat import add_chat_message, get_chat_messages, reset_user  # noqa: E402
from app.database.portfolio import (  # noqa: E402
    InsufficientCash,
    InsufficientShares,
    TradeRejected,
    add_watchlist,
    apply_trade,
    get_cash,
    get_positions,
    get_trades,
    remove_watchlist,
)
from app.database.snapshots import cleanup_snapshots, get_history, record_snapshot  # noqa: E402

__all__ = [
    "DB_PATH",
    "DEFAULT_CASH",
    "DEFAULT_USER",
    "DEFAULT_WATCHLIST",
    "InsufficientCash",
    "InsufficientShares",
    "TradeRejected",
    "add_chat_message",
    "add_watchlist",
    "apply_trade",
    "cleanup_snapshots",
    "connect",
    "get_cash",
    "get_chat_messages",
    "get_history",
    "get_position_tickers",
    "get_positions",
    "get_trades",
    "get_watchlist_tickers",
    "init_db",
    "record_snapshot",
    "remove_watchlist",
    "reset_user",
    "transaction",
    "utc_now_iso",
]
