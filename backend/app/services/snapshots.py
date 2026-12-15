# backend/app/services/snapshots.py
"""Portfolio snapshot math: cleanup tiers and history downsampling (PLAN.md §7-8).

Pure functions on plain rows: no database access and no clock. The caller passes
`now` in, so the tiers are deterministic under test (functional core, like
GBMSimulator).
"""

import math
from bisect import bisect_left
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

DAY = 86_400

# (max age in seconds, slot length in seconds); None keeps every row (PLAN.md §7)
TIERS: tuple[tuple[float, int | None], ...] = (
    (DAY, None),  # under 1 day: every snapshot
    (7 * DAY, 600),  # 1 to 7 days: one per 10 minutes
    (30 * DAY, 3600),  # 7 to 30 days: one per hour
    (math.inf, DAY),  # over 30 days: one per day
)

HISTORY_LIMIT = 500  # most points GET /api/portfolio/history returns (PLAN.md §8)


def parse_epoch(ts: str) -> float:
    """Epoch seconds of an ISO 8601 timestamp. A naive timestamp is taken to be UTC.

    Accepts both the database format (2026-12-11T15:30:00Z) and the SSE format
    with milliseconds (2026-12-11T15:30:00.500Z).
    """
    parsed = datetime.fromisoformat(ts)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.timestamp()


@dataclass(frozen=True, slots=True)
class SnapshotRow:
    id: int
    recorded_at: str  # ISO 8601 UTC, as stored
    total_value: float

    @property
    def epoch(self) -> float:
        return parse_epoch(self.recorded_at)


def _ordered(rows: Sequence[SnapshotRow]) -> list[tuple[float, SnapshotRow]]:
    """Rows paired with their epoch, oldest first; equal timestamps order by id."""
    return sorted(((r.epoch, r) for r in rows), key=lambda pair: (pair[0], pair[1].id))


def keep_ids(rows: Sequence[SnapshotRow], now: float) -> set[int]:
    """The ids to keep: the last row in each slot of its age tier, plus the first and latest.

    A row's tier is the first whose max age exceeds `now - epoch`, so a row exactly
    one day old is already in the 10-minute tier. Its slot is
    `floor(epoch / slot seconds)`: the Unix epoch starts at UTC midnight, so slots
    align to UTC clock time and a row exactly on a boundary belongs to the slot that
    starts there. Within a slot the last row by (timestamp, id) wins.

    Running it again on its own output with the same clock keeps the same set. The
    600, 3600 and 86400 s slots nest, and a row only ever moves to a coarser tier as
    it ages, so a later cleanup never needs a row an earlier one deleted.
    """
    if not rows:
        return set()
    ordered = _ordered(rows)
    keep = {ordered[0][1].id, ordered[-1][1].id}
    last_in_slot: dict[tuple[int, int], int] = {}
    for epoch, row in ordered:
        slot = next(seconds for max_age, seconds in TIERS if now - epoch < max_age)
        if slot is None:
            keep.add(row.id)
        else:
            last_in_slot[(slot, int(epoch // slot))] = row.id  # ascending: the last write wins
    return keep | set(last_in_slot.values())


def downsample_by_time(
    rows: Sequence[SnapshotRow], limit: int = HISTORY_LIMIT
) -> list[SnapshotRow]:
    """At most `limit` rows, oldest first, spread evenly by time rather than by row count.

    The first and latest rows are always included. Each interior point is the row
    nearest to an evenly spaced target time (a tie picks the earlier row); rows
    chosen twice appear once, so the result can be shorter than `limit` when the
    history has gaps (PLAN.md §8 allows this). With `limit` rows or fewer, all of
    them are returned in order.
    """
    if limit < 2:
        raise ValueError(f"limit must be at least 2, got {limit}")
    ordered = _ordered(rows)
    if len(ordered) <= limit:
        return [row for _, row in ordered]

    epochs = [epoch for epoch, _ in ordered]
    first, last = epochs[0], epochs[-1]
    chosen = {0, len(ordered) - 1}
    for k in range(1, limit - 1):
        target = first + (last - first) * k / (limit - 1)
        i = bisect_left(epochs, target)  # first row at or after the target
        if i > 0 and (i == len(epochs) or target - epochs[i - 1] <= epochs[i] - target):
            i -= 1
        chosen.add(i)
    return [ordered[i][1] for i in sorted(chosen)]
