"""SQLite schema, seed data and connection helpers (PLAN.md §7).

The database lives at /app/db/finally.db in Docker (the finally-data volume) and at
<repo>/db/finally.db when the backend runs from a checkout.
"""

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


DB_PATH: Path = _default_db_path()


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
