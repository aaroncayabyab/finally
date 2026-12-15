from datetime import UTC, datetime, timedelta

from app.database import cleanup_snapshots, connect, get_history, record_snapshot

NOW = datetime(2026, 12, 14, 12, 0, 0, tzinfo=UTC)


def iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z")


def bulk(rows: list[tuple[float, datetime]]) -> None:
    with connect() as conn:
        conn.executemany(
            "INSERT INTO portfolio_snapshots (total_value, recorded_at) VALUES (?, ?)",
            [(v, iso(t)) for v, t in rows],
        )


def remaining() -> list[str]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT recorded_at FROM portfolio_snapshots ORDER BY recorded_at, id"
        ).fetchall()
    return [r[0] for r in rows]


def test_record_snapshot(db_path):
    snap = record_snapshot(10025.0)
    assert snap["total_value"] == 10025.0 and snap["recorded_at"].endswith("Z")
    record_snapshot(1.0, recorded_at="2026-01-01T00:00:00Z")
    assert get_history() == [
        {"total_value": 1.0, "recorded_at": "2026-01-01T00:00:00Z"},
        snap,
    ]


# --- cleanup ---------------------------------------------------------------


def test_cleanup_keeps_everything_under_a_day(db_path):
    bulk([(1.0, NOW - timedelta(minutes=m)) for m in range(23 * 60)])  # 1/min for 23h
    assert cleanup_snapshots(NOW) == 0
    assert len(remaining()) == 23 * 60


def test_cleanup_tiers_keep_last_in_each_slot(db_path):
    # One snapshot per minute in a 1-hour window at each tier depth, plus a recent one.
    windows = {
        "1-7d": NOW - timedelta(days=3),   # 10-minute slots -> 6 kept
        "7-30d": NOW - timedelta(days=10),  # hourly slots -> 1 kept
        ">30d": NOW - timedelta(days=40),  # daily slots -> 1 kept
    }
    for start in windows.values():
        start = start.replace(minute=0, second=0)
        for m in range(60):
            record_snapshot(1.0, iso(start + timedelta(minutes=m, seconds=30)))
    record_snapshot(2.0, iso(NOW - timedelta(minutes=5)))  # latest

    deleted = cleanup_snapshots(NOW)
    left = remaining()
    old = windows[">30d"].replace(minute=0, second=0)
    mid = windows["7-30d"].replace(minute=0, second=0)
    recent = windows["1-7d"].replace(minute=0, second=0)

    # >30d: the very first snapshot is kept, plus the last in its day slot
    assert iso(old + timedelta(seconds=30)) in left
    assert iso(old + timedelta(minutes=59, seconds=30)) in left
    assert sum(t.startswith(iso(old)[:10]) for t in left) == 2
    # 7-30d: last of the hour
    assert [t for t in left if t.startswith(iso(mid)[:13])] == [
        iso(mid + timedelta(minutes=59, seconds=30))
    ]
    # 1-7d: last in each 10-minute slot (minutes 9, 19, ... 59)
    assert [t for t in left if t.startswith(iso(recent)[:13])] == [
        iso(recent + timedelta(minutes=m, seconds=30)) for m in (9, 19, 29, 39, 49, 59)
    ]
    assert left[-1] == iso(NOW - timedelta(minutes=5))
    assert len(left) == 2 + 1 + 6 + 1
    assert deleted == 181 - len(left)


def test_cleanup_always_keeps_first_and_latest(db_path):
    first = NOW - timedelta(days=100, minutes=10)
    record_snapshot(1.0, iso(first))
    record_snapshot(2.0, iso(first + timedelta(minutes=1)))  # same day slot, last in slot
    record_snapshot(3.0, iso(NOW - timedelta(days=50, minutes=2)))
    record_snapshot(4.0, iso(NOW - timedelta(days=50, minutes=1)))  # latest, same slot
    cleanup_snapshots(NOW)
    assert remaining() == [
        iso(first),
        iso(first + timedelta(minutes=1)),
        iso(NOW - timedelta(days=50, minutes=1)),
    ]


def test_cleanup_is_idempotent(db_path):
    bulk([(1.0, NOW - timedelta(minutes=7 * i)) for i in range(45 * 24 * 60 // 7)])
    first_pass = cleanup_snapshots(NOW)
    after = remaining()
    assert first_pass > 0
    assert cleanup_snapshots(NOW) == 0
    assert remaining() == after
    # a later run only thins further; a repeat at that time changes nothing
    later = NOW + timedelta(hours=1)
    cleanup_snapshots(later)
    after_later = remaining()
    assert cleanup_snapshots(later) == 0
    assert remaining() == after_later


def test_cleanup_slots_are_utc_aligned(db_path):
    # 10:59:59 and 11:00:00 are one second apart but in different hourly slots
    base = (NOW - timedelta(days=10)).replace(hour=10, minute=59, second=59)
    record_snapshot(0.0, iso(base - timedelta(days=1)))  # first
    record_snapshot(1.0, iso(base))
    record_snapshot(2.0, iso(base + timedelta(seconds=1)))
    record_snapshot(9.0, iso(NOW))  # latest
    assert cleanup_snapshots(NOW) == 0


def test_cleanup_handles_tiny_tables(db_path):
    assert cleanup_snapshots(NOW) == 0
    record_snapshot(1.0, iso(NOW - timedelta(days=90)))
    record_snapshot(1.0, iso(NOW - timedelta(days=90)))
    assert cleanup_snapshots(NOW) == 0
    assert len(remaining()) == 2


def test_cleanup_ignores_other_users(db_path):
    with connect() as conn:
        for m in range(5):
            conn.execute(
                "INSERT INTO portfolio_snapshots (user_id, total_value, recorded_at) "
                "VALUES ('other', 1, ?)",
                (iso(NOW - timedelta(days=40, minutes=m)),),
            )
    assert cleanup_snapshots(NOW) == 0


# --- history ---------------------------------------------------------------


def test_history_returns_all_when_under_limit(db_path):
    for i in range(10):
        record_snapshot(float(i), iso(NOW + timedelta(minutes=i)))
    hist = get_history()
    assert [h["total_value"] for h in hist] == [float(i) for i in range(10)]


def test_history_caps_and_keeps_first_and_latest(db_path):
    bulk([(float(i), NOW + timedelta(minutes=i)) for i in range(2000)])
    hist = get_history()
    assert len(hist) == 500
    assert hist[0]["total_value"] == 0.0 and hist[-1]["total_value"] == 1999.0
    times = [h["recorded_at"] for h in hist]
    assert times == sorted(times)


def test_history_is_spaced_by_time_not_rows(db_path):
    # 1000 rows packed into the first minute, then one row per day for 10 days.
    bulk([(0.0, NOW + timedelta(milliseconds=50 * s)) for s in range(1000)])
    for d in range(1, 11):
        record_snapshot(float(d), iso(NOW + timedelta(days=d)))
    hist = get_history(max_points=20)
    assert hist[0]["recorded_at"] == iso(NOW)
    assert hist[-1]["total_value"] == 10.0
    # Row-based sampling would return ~all dense rows; time-based returns each daily row
    assert [h["total_value"] for h in hist if h["total_value"] > 0] == [
        float(d) for d in range(1, 11)
    ]
    assert len(hist) < 20


def test_history_with_identical_timestamps(db_path):
    for i in range(10):
        record_snapshot(float(i), iso(NOW))
    hist = get_history(max_points=3)
    assert [h["total_value"] for h in hist] == [0.0, 9.0]


def test_history_empty(db_path):
    assert get_history() == []
