"""Portfolio snapshots: recording, history selection and cleanup (PLAN.md §7, §8)."""

from bisect import bisect_left
from datetime import UTC, datetime
from pathlib import Path

from app.database import DEFAULT_USER, connect, transaction, utc_now_iso

DAY = 86400

# (max age in seconds, slot width in seconds); 0 = keep every snapshot
_TIERS = (
    (1 * DAY, 0),
    (7 * DAY, 600),
    (30 * DAY, 3600),
    (None, DAY),
)


def parse_ts(ts: str) -> datetime:
    """Parse an ISO 8601 timestamp; a naive one is taken as UTC."""
    dt = datetime.fromisoformat(ts)
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def record_snapshot(
    total_value: float,
    recorded_at: str | None = None,
    user_id: str = DEFAULT_USER,
    db_path: Path | None = None,
) -> dict:
    recorded_at = recorded_at or utc_now_iso()
    with transaction(db_path) as conn:
        conn.execute(
            "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) VALUES (?, ?, ?)",
            (user_id, total_value, recorded_at),
        )
    return {"total_value": total_value, "recorded_at": recorded_at}


def _load(conn, user_id: str) -> list:
    return conn.execute(
        "SELECT id, total_value, recorded_at FROM portfolio_snapshots "
        "WHERE user_id = ? ORDER BY recorded_at, id",
        (user_id,),
    ).fetchall()


def get_history(
    max_points: int = 500, user_id: str = DEFAULT_USER, db_path: Path | None = None
) -> list[dict]:
    """Snapshots oldest first, at most max_points.

    With more rows stored, picks the row nearest to each of max_points target times evenly
    spaced across [first, latest], dropping duplicates, so the result may be shorter. The
    first and latest are always included.
    """
    with connect(db_path) as conn:
        rows = _load(conn, user_id)

    def out(sel):
        return [{"total_value": r["total_value"], "recorded_at": r["recorded_at"]} for r in sel]

    if len(rows) <= max_points:
        return out(rows)
    if max_points <= 1:
        return out(rows[-1:]) if max_points == 1 else []

    times = [parse_ts(r["recorded_at"]).timestamp() for r in rows]
    t0, t1 = times[0], times[-1]
    step = (t1 - t0) / (max_points - 1)
    picked = {0, len(rows) - 1}
    for i in range(1, max_points - 1):
        target = t0 + i * step
        j = bisect_left(times, target)
        if j > 0 and (j == len(times) or target - times[j - 1] <= times[j] - target):
            j -= 1
        picked.add(j)
    return out(rows[i] for i in sorted(picked))


def _slot_key(t: datetime, now: datetime) -> tuple | None:
    """(tier, slot) a snapshot falls in; None for the keep-everything tier."""
    age = (now - t).total_seconds()
    epoch = int(t.timestamp())
    for tier, (max_age, width) in enumerate(_TIERS):
        if max_age is None or age < max_age:
            return None if width == 0 else (tier, epoch // width)
    raise AssertionError("unreachable")


def cleanup_snapshots(
    now: datetime | None = None, user_id: str = DEFAULT_USER, db_path: Path | None = None
) -> int:
    """Thin old snapshots by age tier; return the number of rows deleted.

    Under 1 day: keep all; 1-7 days: last per 10 minutes; 7-30 days: last per hour; older:
    last per day. Slots are aligned to UTC clock time. The first and latest snapshots are
    always kept. Deletes in one transaction, and a second run with the same `now` changes
    nothing.
    """
    now = now or datetime.now(UTC)
    if now.tzinfo is None:
        now = now.replace(tzinfo=UTC)
    with transaction(db_path) as conn:
        rows = _load(conn, user_id)
        if len(rows) <= 2:
            return 0
        last_in_slot: dict[tuple, int] = {}
        for r in rows:  # ordered by time, so the last write per slot wins
            key = _slot_key(parse_ts(r["recorded_at"]), now)
            if key is not None:
                last_in_slot[key] = r["id"]
        keep = set(last_in_slot.values()) | {rows[0]["id"], rows[-1]["id"]}
        doomed = [
            (r["id"],)
            for r in rows
            if r["id"] not in keep and _slot_key(parse_ts(r["recorded_at"]), now) is not None
        ]
        conn.executemany("DELETE FROM portfolio_snapshots WHERE id = ?", doomed)
    return len(doomed)

