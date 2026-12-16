# backend/tests/services/test_snapshot_math.py
"""Snapshot cleanup tiers and history downsampling, on plain rows with a fixed clock."""

import math
import random
from datetime import UTC, datetime

import pytest

from app.services import snapshots
from app.services.snapshots import (
    HISTORY_LIMIT,
    TIERS,
    SnapshotRow,
    downsample_by_time,
    keep_ids,
    parse_epoch,
)

DAY = 86_400
# Deliberately off every slot boundary, so tests pick their boundaries explicitly
NOW = datetime(2026, 12, 15, 12, 3, 7, tzinfo=UTC).timestamp()


def iso(epoch: float) -> str:
    """The database timestamp format: seconds precision with a Z suffix."""
    return datetime.fromtimestamp(epoch, UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def row(row_id: int, epoch: float, total_value: float = 10_000.0):
    return SnapshotRow(id=row_id, recorded_at=iso(epoch), total_value=total_value)


def slot_start(epoch: float, seconds: int) -> int:
    return int(epoch // seconds) * seconds


def anchors(first_epoch: float, latest_epoch: float) -> list:
    """A first and a latest row, which keep_ids always keeps."""
    return [row(1, first_epoch), row(2, latest_epoch)]


# --- parse_epoch and SnapshotRow -----------------------------------------


def test_parse_epoch_ignores_millisecond_suffix():
    assert parse_epoch("2026-12-11T15:30:00Z") == parse_epoch("2026-12-11T15:30:00.000Z")


def test_parse_epoch_matches_utc_datetime():
    expected = datetime(2026, 12, 11, 15, 30, tzinfo=UTC).timestamp()
    assert parse_epoch("2026-12-11T15:30:00Z") == expected


def test_parse_epoch_takes_naive_timestamps_as_utc():
    assert parse_epoch("2026-12-11T15:30:00") == parse_epoch("2026-12-11T15:30:00Z")


def test_snapshot_row_epoch_parses_recorded_at():
    assert row(7, NOW).epoch == int(NOW)


# --- keep_ids: small inputs ------------------------------------------------


def test_keep_ids_on_no_rows_keeps_nothing():
    assert keep_ids([], NOW) == set()


def test_keep_ids_keeps_a_single_row():
    assert keep_ids([row(5, NOW - 40 * DAY)], NOW) == {5}


def test_keep_ids_keeps_both_of_two_rows():
    rows = [row(5, NOW - 40 * DAY), row(6, NOW - 40 * DAY + 60)]  # same day slot
    assert keep_ids(rows, NOW) == {5, 6}


# --- keep_ids: tiers --------------------------------------------------------


def test_rows_under_one_day_old_are_all_kept():
    rows = [row(i, NOW - DAY + 60 + i * 60) for i in range(100)]
    assert keep_ids(rows, NOW) == {r.id for r in rows}


def test_one_to_seven_days_keeps_last_row_per_ten_minute_slot():
    start = slot_start(NOW - 3 * DAY, 600)
    in_slot = [row(10 + i, start + i * 60) for i in range(10)]  # one per minute
    rows = anchors(start - 2 * DAY, NOW - 60) + in_slot
    assert keep_ids(rows, NOW) == {1, 2, 19}


def test_seven_to_thirty_days_keeps_last_row_per_utc_hour():
    hour = slot_start(NOW - 10 * DAY, 3600)
    first_hour = [row(10 + i, hour + i * 300) for i in range(12)]  # every 5 minutes
    second_hour = [row(30 + i, hour + 3600 + i * 300) for i in range(12)]
    rows = anchors(hour - 5 * DAY, NOW - 60) + first_hour + second_hour
    assert keep_ids(rows, NOW) == {1, 2, 21, 41}


def test_over_thirty_days_keeps_last_row_per_utc_day():
    day = slot_start(NOW - 40 * DAY, DAY)
    in_day = [row(10 + i, day + i * 7200) for i in range(12)]  # every 2 hours
    rows = anchors(day - 5 * DAY, NOW - 60) + in_day
    assert keep_ids(rows, NOW) == {1, 2, 21}


def test_row_exactly_one_day_old_is_in_ten_minute_tier():
    # Both rows share a 10-minute slot (NOW is not on a slot boundary). If the row aged
    # exactly one day were in the keep-everything tier, the older one would be the only
    # row of its slot and would be kept.
    assert slot_start(NOW - DAY, 600) == slot_start(NOW - DAY - 1, 600)
    rows = anchors(NOW - 5 * DAY, NOW - 60) + [row(10, NOW - DAY - 1), row(11, NOW - DAY)]
    assert keep_ids(rows, NOW) == {1, 2, 11}


def test_rows_just_under_one_day_old_keep_every_slot_mate():
    assert slot_start(NOW - DAY + 1, 600) == slot_start(NOW - DAY + 2, 600)
    rows = anchors(NOW - 5 * DAY, NOW - 60) + [row(10, NOW - DAY + 1), row(11, NOW - DAY + 2)]
    assert keep_ids(rows, NOW) == {1, 2, 10, 11}


def test_row_on_slot_boundary_belongs_to_slot_that_starts_there():
    boundary = slot_start(NOW - 3 * DAY, 600)
    before, on, after = boundary - 1, boundary, boundary + 1
    rows = anchors(NOW - 5 * DAY, NOW - 60) + [row(10, before), row(11, on), row(12, after)]
    # 10 is the last of the slot ending at the boundary; 11 and 12 share the next slot
    assert keep_ids(rows, NOW) == {1, 2, 10, 12}


def test_slots_align_to_utc_clock_time():
    # Two rows on either side of a UTC hour are in different hour slots, even 1 s apart
    hour = slot_start(NOW - 10 * DAY, 3600)
    rows = anchors(NOW - 20 * DAY, NOW - 60) + [row(10, hour - 1), row(11, hour)]
    assert keep_ids(rows, NOW) == {1, 2, 10, 11}


def test_equal_timestamps_in_a_slot_keep_highest_id():
    start = slot_start(NOW - 3 * DAY, 600) + 120
    tied = [row(31, start), row(33, start), row(32, start)]
    rows = anchors(NOW - 5 * DAY, NOW - 60) + tied
    assert keep_ids(rows, NOW) == {1, 2, 33}


def test_first_row_is_kept_even_when_not_last_in_its_slot():
    start = slot_start(NOW - 3 * DAY, 600)
    rows = [row(1, start), row(10, start + 60), row(2, NOW - 60)]
    assert keep_ids(rows, NOW) == {1, 10, 2}


def test_keep_ids_does_not_depend_on_input_order():
    rows = random_rows(500, seed=3)
    shuffled = list(rows)
    random.Random(4).shuffle(shuffled)
    assert keep_ids(shuffled, NOW) == keep_ids(rows, NOW)


# --- keep_ids: idempotence and nesting ---------------------------------------


def random_rows(count: int, seed: int, span_days: int = 60) -> list:
    rng = random.Random(seed)
    epochs = [int(NOW) - rng.randrange(span_days * DAY) for _ in range(count)]
    return [row(i + 1, epoch) for i, epoch in enumerate(epochs)]


def test_cleanup_twice_changes_nothing():
    rows = random_rows(5_000, seed=1)
    kept = keep_ids(rows, NOW)
    assert 0 < len(kept) < len(rows)
    assert keep_ids([r for r in rows if r.id in kept], NOW) == kept


def test_cleanup_always_keeps_first_and_latest():
    rows = random_rows(5_000, seed=2)
    ordered = sorted(rows, key=lambda r: (r.epoch, r.id))
    kept = keep_ids(rows, NOW)
    assert {ordered[0].id, ordered[-1].id} <= kept


@pytest.mark.parametrize("later_days", [3, 10])
def test_later_cleanup_never_needs_a_deleted_row(later_days):
    rows = random_rows(5_000, seed=7)
    kept = keep_ids(rows, NOW)
    kept_rows = [r for r in rows if r.id in kept]
    assert len(kept_rows) < len(rows)
    later = NOW + later_days * DAY
    assert keep_ids(kept_rows, later) == keep_ids(rows, later)


# --- downsample_by_time ------------------------------------------------------


def test_downsample_returns_all_rows_in_order_when_within_limit():
    rows = random_rows(500, seed=5)
    shuffled = list(rows)
    random.Random(6).shuffle(shuffled)
    result = downsample_by_time(shuffled)
    assert result == sorted(rows, key=lambda r: (r.epoch, r.id))


def test_downsample_default_limit_is_500():
    assert HISTORY_LIMIT == 500
    rows = random_rows(2_000, seed=8)
    assert len(downsample_by_time(rows)) <= 500


def test_downsample_spaces_points_by_time_not_by_row_count():
    # 1,500 rows in the latest hour and 500 spread over 29 earlier days
    recent = [row(10_000 + i, NOW - 3600 + i * 2) for i in range(1_500)]
    step = 29 * DAY // 500
    spread = [row(1 + i, NOW - 30 * DAY + i * step) for i in range(500)]
    rows = spread + recent
    result = downsample_by_time(rows)

    assert len(result) <= 500
    assert result[0].id == spread[0].id
    assert result[-1].id == recent[-1].id
    keys = [(r.epoch, r.id) for r in result]
    assert keys == sorted(keys) and len(set(keys)) == len(keys)
    assert len({r.id for r in result}) == len(result)
    older_than_a_day = [r for r in result if NOW - r.epoch > DAY]
    assert len(older_than_a_day) >= 400  # row-count sampling would give about 125


def test_downsample_of_identical_timestamps_is_first_and_latest():
    rows = [row(i + 1, NOW) for i in range(600)]
    result = downsample_by_time(rows)
    assert [r.id for r in result] == [1, 600]


def test_downsample_tie_between_two_rows_picks_the_earlier():
    # limit 3 has one interior target, at offset 2: rows at offsets 1 and 3 are equally near
    rows = [row(1, NOW), row(2, NOW + 1), row(3, NOW + 3), row(4, NOW + 4)]
    result = downsample_by_time(rows, limit=3)
    assert [r.id for r in result] == [1, 2, 4]


@pytest.mark.parametrize(
    ("offsets", "expected"),
    [
        ((0, 3, 9, 10), [1, 2, 4]),  # target at offset 5: 3 is nearer than 9
        ((0, 1, 6, 10), [1, 3, 4]),  # target at offset 5: 6 is nearer than 1
    ],
)
def test_downsample_picks_the_row_nearest_each_target(offsets, expected):
    rows = [row(i + 1, NOW + offset) for i, offset in enumerate(offsets)]
    result = downsample_by_time(rows, limit=3)
    assert [r.id for r in result] == expected


def test_downsample_respects_a_small_limit():
    rows = random_rows(100, seed=9)
    ordered = sorted(rows, key=lambda r: (r.epoch, r.id))
    result = downsample_by_time(rows, limit=5)
    assert 2 <= len(result) <= 5
    assert result[0] == ordered[0] and result[-1] == ordered[-1]


@pytest.mark.parametrize("limit", [1, 0, -3])
def test_downsample_rejects_limit_below_two(limit):
    with pytest.raises(ValueError):
        downsample_by_time([row(1, NOW), row(2, NOW + 1)], limit=limit)


def test_tiers_constant_matches_plan():
    assert snapshots.DAY == DAY
    assert TIERS == ((DAY, None), (7 * DAY, 600), (30 * DAY, 3600), (math.inf, DAY))
