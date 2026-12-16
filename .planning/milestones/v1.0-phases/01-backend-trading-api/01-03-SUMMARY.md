---
phase: 01-backend-trading-api
plan: 03
subsystem: database
tags: [python, snapshots, background-tasks, asyncio, pytest, tdd]

requires: []
provides:
  - "app.services.snapshots: DAY, TIERS, HISTORY_LIMIT, parse_epoch, SnapshotRow, keep_ids, downsample_by_time (pure, no sqlite3, no clock)"
  - "app.tasks.run_periodic(fn, interval, *, run_immediately): error-tolerant, cancellable background loop"
affects: [01-07 snapshot recorder and cleanup wiring, GET /api/portfolio/history, app lifespan]

actuals:
  tokens: 5000
  tasks: 2
  commits: 6
plan_head_before: 19833a4c9d661dcf8bf2e8c04be42e32c91f236c
plan_head_after: b0bdd4556906f25aa5bc32302e8423e916ec825a

tech-stack:
  added: []
  patterns:
    - "Functional core for snapshot math: the clock (`now`) is always passed in"
    - "UTC-aligned slots via floor(epoch / slot seconds); ties ordered by (epoch, id)"
    - "run_periodic: catch Exception per iteration, re-raise CancelledError, sleep a full interval after a failure"

key-files:
  created:
    - backend/app/services/snapshots.py
    - backend/app/tasks/__init__.py
    - backend/app/tasks/periodic.py
    - backend/tests/services/__init__.py
    - backend/tests/services/test_snapshot_math.py
    - backend/tests/tasks/__init__.py
    - backend/tests/tasks/test_periodic.py
  modified: []

key-decisions:
  - "downsample_by_time breaks an equal-distance tie toward the earlier row, and dedupes chosen indices, so a gappy history returns fewer than 500 points (PLAN.md §8 allows this)"
  - "keep_ids and downsample_by_time share one (epoch, id) sort so equal timestamps resolve to the highest id in both"

patterns-established:
  - "RED tests import the not-yet-existing module inside the test body, so RED fails in the call phase rather than at collection; imports are hoisted to module level once GREEN lands"

requirements-completed: [SNAP-01, SNAP-03, SNAP-04]

coverage:
  - id: D1
    description: "keep_ids implements the PLAN.md §7 cleanup tiers with UTC-aligned slots, first/latest retention, boundary and tie rules, idempotence and nesting"
    requirement: SNAP-04
    verification:
      - kind: unit
        ref: "backend/tests/services/test_snapshot_math.py (keep_ids tier, boundary, tie, idempotence and nesting tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "downsample_by_time returns at most 500 rows spaced by time, ascending, always including first and latest"
    requirement: SNAP-03
    verification:
      - kind: unit
        ref: "backend/tests/services/test_snapshot_math.py#test_downsample_spaces_points_by_time_not_by_row_count"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_snapshot_math.py#test_downsample_tie_between_two_rows_picks_the_earlier"
        status: pass
    human_judgment: false
  - id: D3
    description: "run_periodic background runner that logs errors and keeps going, waits an interval first unless run_immediately, and stops on cancellation"
    requirement: SNAP-01
    verification:
      - kind: unit
        ref: "backend/tests/tasks/test_periodic.py (6 tests)"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-15
status: complete
---

# Phase 01 Plan 03: Snapshot Math and Periodic Runner Summary

**Pure snapshot cleanup tiers (`keep_ids`) and time-spaced history downsampling (`downsample_by_time`) on a fixed clock, plus an error-tolerant, cancellable `run_periodic` loop, ready for plan 01-07 to wire to SQLite and the lifespan.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-15T15:23:05Z
- **Completed:** 2026-12-15T15:30:00Z
- **Tasks:** 2
- **Files modified:** 7 (all new)

## Accomplishments

- `keep_ids(rows, now)` keeps every row under 1 day old, the last row per 10-minute, hourly and daily UTC slot for the older tiers, and always the first and latest rows. A row exactly 1 day old is already in the 10-minute tier, a row on a slot boundary belongs to the slot that starts there, and equal timestamps resolve to the highest id.
- Property tests on 5,000 seeded random rows over 60 days prove idempotence (a second run keeps the same set) and nesting (cleanup 3 and 10 days later gives the same result on the kept rows as on all rows).
- `downsample_by_time(rows, limit=500)` picks the row nearest to each evenly spaced target time. With 1,500 rows in the last hour and 500 spread over 29 days it keeps at least 400 older points, where sampling by row count would keep about 125.
- `run_periodic` survives exceptions (logged with traceback on `app.tasks.periodic`), never spins, and stops on cancellation, including a `CancelledError` raised by the function itself.
- Mutation check: 7 hand mutations of `snapshots.py` (tier `<` to `<=`, reversed tie order, ceil slots, tie-break direction, dropping first, dropping latest, `<=` to `<` on the limit) are each caught by at least one test.

## Task Commits

1. **Task 1: Pure snapshot math**
   - `9b3aaba` test: failing tests for cleanup tiers and downsampling (RED)
   - `030e278` feat: implement keep_ids, downsample_by_time, parse_epoch, SnapshotRow (GREEN)
   - `c1aa5b3` test: harden tests (fix an O(n^2) helper, add nearest-row and tie tests) and import at module level
2. **Task 2: run_periodic**
   - `0748658` test: failing tests for run_periodic (RED)
   - `82abdf5` feat: run_periodic and the app.tasks package (GREEN)
   - `b0bdd45` refactor: import run_periodic at module level in its tests

## TDD Evidence

- **RED, Task 1:** 31 tests in `tests/services/test_snapshot_math.py`, all failing in the call phase with `ModuleNotFoundError: app.services.snapshots`. JUnit evidence was classified `RED_EVIDENCE_OK` (target `test_keep_ids_on_no_rows_keeps_nothing`). Semantic assessment: every target ran and failed because the implementation was missing. There were no collection, fixture or syntax faults.
- **RED, Task 2:** 6 tests in `tests/tasks/test_periodic.py`, all failing in the call phase with `ModuleNotFoundError: app.tasks`. Evidence was `RED_EVIDENCE_OK` (target `test_an_error_is_logged_and_the_loop_keeps_going`), with the same semantic assessment.
- **GREEN:** 34 snapshot tests and 6 periodic tests pass. The periodic tests were run 6 times in a row with no flakes.
- **REFACTOR:** module-level imports replaced the RED-only lazy imports, with no behavior change.

## Files Created/Modified

- `backend/app/services/snapshots.py`: pure cleanup tiers, UTC slot math and time-spaced downsampling (no `sqlite3`, no clock)
- `backend/app/tasks/periodic.py`: `run_periodic` background loop
- `backend/app/tasks/__init__.py`: package surface, `__all__ = ["run_periodic"]`
- `backend/tests/services/test_snapshot_math.py`: 34 tier, boundary, tie, property and downsampling tests
- `backend/tests/tasks/test_periodic.py`: 6 timing, error, cancellation and export tests
- `backend/tests/services/__init__.py`, `backend/tests/tasks/__init__.py`: test packages

## Verification

- `cd backend && .venv/bin/python -m pytest -q tests`: 142 passed (102 baseline + 40 new), on Python 3.14.2 (venv) and on Python 3.12 (`uv run --python 3.12`)
- `ruff check app tests` and `ruff format --check app tests`: clean
- Acceptance greps: `def keep_ids` 1, `def downsample_by_time` 1, non-comment `sqlite3` in snapshots.py 0, `async def run_periodic` 1, `run_periodic` in `app/tasks/__init__.py` 2

## Decisions Made

- An equal-distance tie in `downsample_by_time` picks the earlier row, as the plan says, and a test now pins this.
- `keep_ids` and `downsample_by_time` share one `(epoch, id)` sort helper, so ties order the same way in both.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Quadratic nesting property test**
- **Found during:** Task 1 (GREEN run took 43 s)
- **Issue:** the nesting test called `keep_ids(rows, NOW)` inside a list comprehension, once per row (5,000 runs over 5,000 rows).
- **Fix:** compute the kept set once. Task 1 tests now run in about 0.1 s.
- **Files modified:** backend/tests/services/test_snapshot_math.py
- **Committed in:** c1aa5b3

**2. [Rule 2 - Missing coverage] Downsample tie-break was untested**
- **Found during:** Task 1 (mutation check)
- **Issue:** flipping the tie-break from "earlier row" to "later row" still passed every test.
- **Fix:** added `test_downsample_tie_between_two_rows_picks_the_earlier` and a parametrized nearest-row test. The mutation is now caught.
- **Files modified:** backend/tests/services/test_snapshot_math.py
- **Committed in:** c1aa5b3

---

**Total deviations:** 2 auto-fixed (1 bug in a test, 1 coverage gap)
**Impact on plan:** test-quality fixes only. No scope change and no production code outside the plan's files.

## Issues Encountered

None.

## Known Stubs

None.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 01-07 can import `SnapshotRow`, `keep_ids`, `downsample_by_time`, `HISTORY_LIMIT` from `app.services.snapshots` and `run_periodic` from `app.tasks`. It only needs to add the SQL wrappers (read `id, recorded_at`, delete the complement in one `BEGIN IMMEDIATE`) and start the two tasks in the lifespan.
- SNAP-01, SNAP-03 and SNAP-04 are also declared by plan 01-07, so `requirements.ready-ids` reports them blocked. REQUIREMENTS.md was not changed here; the post-wave pass settles them.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*

## Self-Check: PASSED

- All 7 created files and the SUMMARY exist on disk
- All 6 task commits (9b3aaba, 030e278, c1aa5b3, 0748658, 82abdf5, b0bdd45) are ancestors of HEAD
- evaluation-scope resolves the plan commits on this branch
