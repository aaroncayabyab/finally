"""SQLite schema, seed data and connection helpers (PLAN.md §7).

The database lives at FINALLY_DB_PATH when that variable is set; otherwise at
/app/db/finally.db in Docker (the finally-data volume) and at <repo>/db/finally.db when the
backend runs from a checkout. Code must read `database.DB_PATH` at call time (tests patch
it); never bind it with `from app.database import DB_PATH`.
"""

import logging
import os
import sqlite3
from collections.abc import Iterator
from contextlib import AbstractContextManager, closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path

DEFAULT_USER = "default"
DEFAULT_CASH = 10000.0
DEFAULT_WATCHLIST = ("AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX")
SCHEMA_VERSION = 1  # PRAGMA user_version, for future migrations

log = logging.getLogger(__name__)

_SCHEMA = Path(__file__).with_name("schema.sql")
_BACKEND_ROOT = Path(__file__).resolve().parents[2]  # /app in Docker, <repo>/backend locally


def _default_db_path() -> Path:
    """/app/db in Docker (the Dockerfile creates it); otherwise the repo's top-level db/."""
    in_place = _BACKEND_ROOT / "db"
    db_dir = in_place if in_place.is_dir() else _BACKEND_ROOT.parent / "db"
    return db_dir / "finally.db"


def _resolve_db_path() -> Path:
    """FINALLY_DB_PATH if set and non-blank; otherwise the Docker or checkout default."""
    configured = os.environ.get("FINALLY_DB_PATH", "").strip()
    return Path(configured) if configured else _default_db_path()


DB_PATH: Path = _resolve_db_path()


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
def transaction(
    db_path: Path | None = None, *, immediate: bool = True
) -> Iterator[sqlite3.Connection]:
    """One explicit transaction, committed on success and rolled back on any error.

    IMMEDIATE takes the write lock before the first read, so a read-check-write (a trade's
    cash or share check) cannot interleave with another writer (PLAN.md §8). The connection
    runs with isolation_level=None, so Python never issues an implicit BEGIN of its own.
    """
    with closing(sqlite3.connect(db_path or DB_PATH, isolation_level=None, timeout=5.0)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
        try:
            yield conn
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        conn.execute("COMMIT")


def read_transaction(db_path: Path | None = None) -> AbstractContextManager[sqlite3.Connection]:
    """A deferred transaction: several SELECTs see one consistent WAL snapshot."""
    return transaction(db_path, immediate=False)


def seed_defaults(conn: sqlite3.Connection, now: str, user_id: str = DEFAULT_USER) -> None:
    """Cash and the default watchlist in PLAN.md order (§7). Used by init_db and reset."""
    conn.execute(
        "INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET cash_balance = excluded.cash_balance",
        (user_id, DEFAULT_CASH, now),
    )
    conn.executemany(
        "INSERT OR IGNORE INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
        [(user_id, ticker, now) for ticker in DEFAULT_WATCHLIST],
    )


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
            seed_defaults(conn, utc_now_iso())
        # PRAGMA takes no bound parameters; SCHEMA_VERSION is an int constant.
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION:d}")
    log.info("Database: %s", path)


def get_watchlist_tickers(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[str]:
    """Watched tickers, oldest first; same-second adds in insertion order (rowid)."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, rowid", (user_id,)
        ).fetchall()
    return [r["ticker"] for r in rows]


def get_position_tickers(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[str]:
    """Tickers with an open position."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM positions WHERE user_id = ? ORDER BY ticker", (user_id,)
        ).fetchall()
    return [r["ticker"] for r in rows]
