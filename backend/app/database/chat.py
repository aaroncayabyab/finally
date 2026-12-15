"""Chat history and account reset (PLAN.md §7, §8 Reset Rules)."""

import json
from pathlib import Path

from app.database import (
    DEFAULT_CASH,
    DEFAULT_USER,
    DEFAULT_WATCHLIST,
    connect,
    transaction,
    utc_now_iso,
)


def _message(row) -> dict:
    return {
        "role": row["role"],
        "content": row["content"],
        "actions": json.loads(row["actions"]) if row["actions"] is not None else None,
        "created_at": row["created_at"],
    }


def add_chat_message(
    role: str,
    content: str,
    actions: dict | None = None,
    user_id: str = DEFAULT_USER,
    db_path: Path | None = None,
) -> dict:
    """Store one message; `actions` is stored as JSON (null for user messages)."""
    created_at = utc_now_iso()
    with transaction(db_path) as conn:
        conn.execute(
            "INSERT INTO chat_messages (user_id, role, content, actions, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (user_id, role, content, None if actions is None else json.dumps(actions), created_at),
        )
    return {"role": role, "content": content, "actions": actions, "created_at": created_at}


def get_chat_messages(
    limit: int | None = None, user_id: str = DEFAULT_USER, db_path: Path | None = None
) -> list[dict]:
    """Messages oldest first; with `limit`, only the last `limit` of them."""
    with connect(db_path) as conn:
        if limit is None:
            rows = conn.execute(
                "SELECT * FROM chat_messages WHERE user_id = ? ORDER BY id", (user_id,)
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT ?",
                (user_id, max(limit, 0)),
            ).fetchall()[::-1]
    return [_message(r) for r in rows]


def reset_user(
    initial_snapshot_value: float = DEFAULT_CASH,
    user_id: str = DEFAULT_USER,
    db_path: Path | None = None,
) -> None:
    """Clear positions, trades, snapshots and chat; restore default cash and watchlist; record
    one snapshot. All in one transaction."""
    now = utc_now_iso()
    with transaction(db_path) as conn:
        for table in ("positions", "trades", "portfolio_snapshots", "chat_messages", "watchlist"):
            conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))
        conn.execute(
            "INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?) "
            "ON CONFLICT (id) DO UPDATE SET cash_balance = excluded.cash_balance",
            (user_id, DEFAULT_CASH, now),
        )
        conn.executemany(
            "INSERT INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
            [(user_id, t, now) for t in DEFAULT_WATCHLIST],
        )
        conn.execute(
            "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) VALUES (?, ?, ?)",
            (user_id, initial_snapshot_value, now),
        )
