---
phase: 01-backend-trading-api
plan: 07
subsystem: api
tags: [fastapi, sqlite, asyncio, snapshots, reset, background-tasks]

requires:
  - phase: 01-backend-trading-api (01-03)
    provides: pure snapshot math (keep_ids, downsample_by_time, SnapshotRow, DAY) and run_periodic
  - phase: 01-backend-trading-api (01-04)
    provides: Portfolio trade path (asyncio.Lock -> to_thread -> BEGIN IMMEDIATE) and the _trade_unit seam
  - phase: 01-backend-trading-api (01-06)
    provides: value_portfolio / read_holdings, Portfolio._price_map, require_same_origin, tests/api fixtures
provides:
  - Snapshot written in the same transaction as every successful trade, stamped with its executed_at
  - Portfolio.record_snapshot / reset / get_history / cleanup_snapshots
  - POST /api/portfolio/reset (D-01 Origin guard) and GET /api/portfolio/history
  - Lifespan-owned background tasks (app.state.background_tasks), SNAPSHOT_SECONDS and CLEANUP_SECONDS in app.main
affects: [frontend, chat, e2e]

actuals:
  tokens: 7900
  tasks: 3
  commits: 6
plan_head_before: ae490be7fde9232c4544cff14a37e15f7c1a58d0
plan_head_after: 9feadc7d1c3bb1d9d5cc667338c81387b28c41ab

tech-stack:
  added: []
  patterns:
    - "Snapshot SQL lives in the imperative shell (services/portfolio.py); services/snapshots.py stays pure"
    - "Every snapshot write (trade, periodic, reset) and cleanup runs under the Portfolio lock in one BEGIN IMMEDIATE unit"
    - "Background loops are created in the lifespan, stored on app.state.background_tasks, cancelled and awaited before source.stop()"

key-files:
  created:
    - backend/tests/services/test_snapshot_service.py
    - backend/tests/api/test_reset_history.py
  modified:
    - backend/app/services/portfolio.py
    - backend/app/api/portfolio.py
    - backend/app/main.py
    - backend/tests/test_app.py

key-decisions:
  - "_trade_unit now takes the price map taken on the loop under the lock with the fill, so the trade snapshot values the account at the same cache state as the fill"
  - "A snapshot is skipped (returns False) when any holding is unpriced or rounds to 0.00; a trade still fills but writes no snapshot (SNAP-02)"
  - "reset returns get_portfolio() while still holding the lock, so the response is exactly the reset state"
  - "Cleanup deletes by id with executemany over the complement of keep_ids, inside one transaction, portfolio_snapshots only"

patterns-established:
  - "Pattern: unit functions (_snapshot_unit, _reset_unit, _history_unit, _cleanup_unit) are module globals run via asyncio.to_thread"
  - "Pattern: lifespan intervals are module constants read at lifespan start, so tests monkeypatch app.main.SNAPSHOT_SECONDS"

requirements-completed: [PORT-07, SNAP-01, SNAP-02, SNAP-03, SNAP-04, FOUND-02, FOUND-06]

coverage:
  - id: D1
    description: "Each successful trade records one snapshot in its own transaction at executed_at; rejected trades record none"
    requirement: SNAP-01
    verification:
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_a_buy_records_one_snapshot_at_its_execution_time"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_a_rejected_trade_records_no_snapshot"
        status: pass
    human_judgment: false
  - id: D2
    description: "Periodic snapshot skips while a holding is unpriced and matches GET /api/portfolio's total"
    requirement: SNAP-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_an_unpriced_holding_skips_the_snapshot_until_it_is_priced"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_snapshot_total_matches_the_portfolio_total"
        status: pass
    human_judgment: false
  - id: D3
    description: "POST /api/portfolio/reset restores the seeded state with one snapshot, guarded by D-01, atomic against a racing trade"
    requirement: PORT-07
    verification:
      - kind: integration
        ref: "backend/tests/api/test_reset_history.py#test_reset_restores_the_seeded_account"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_reset_history.py#test_cross_origin_reset_is_rejected_and_changes_nothing"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_reset_history.py#test_a_trade_racing_a_reset_lands_entirely_before_or_after_it"
        status: pass
    human_judgment: false
  - id: D4
    description: "GET /api/portfolio/history returns at most 500 time-spaced points including first and latest"
    requirement: SNAP-03
    verification:
      - kind: integration
        ref: "backend/tests/api/test_reset_history.py#test_history_is_capped_at_500_points_spaced_by_time"
        status: pass
    human_judgment: false
  - id: D5
    description: "Cleanup deletes exactly what keep_ids drops, is idempotent, touches no other table; runs at startup and hourly"
    requirement: SNAP-04
    verification:
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_cleanup_deletes_exactly_what_keep_ids_drops"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_snapshot_service.py#test_cleanup_never_touches_other_tables"
        status: pass
      - kind: integration
        ref: "backend/tests/test_app.py#test_cleanup_runs_at_startup"
        status: pass
    human_judgment: false
  - id: D6
    description: "Lifespan records snapshots every SNAPSHOT_SECONDS and stops both tasks before the market source, with no asyncio errors"
    requirement: FOUND-06
    verification:
      - kind: integration
        ref: "backend/tests/test_app.py#test_snapshots_are_recorded_every_interval"
        status: pass
      - kind: integration
        ref: "backend/tests/test_app.py#test_shutdown_stops_background_tasks_before_the_source"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 07: Snapshots, Reset, History and Cleanup Summary

**Portfolio snapshots written inside each trade's BEGIN IMMEDIATE transaction and every 60 s by a lifespan task, a one-transaction reset back to the seeded account, a 500-point time-spaced history endpoint, and an hourly tiered cleanup, all through the Portfolio lock.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-15T15:49:03Z
- **Completed:** 2026-12-15T15:54:00Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments
- `_record_snapshot` values the account with `value_portfolio` (the GET /api/portfolio total) and writes nothing when a holding is unpriced. `_trade_unit` calls it inside the trade transaction, stamped with the trade's `executed_at`.
- `Portfolio.reset` holds the lock across one transaction. That transaction clears positions, trades, snapshots, chat and the watchlist, calls `seed_defaults`, and records one $10,000 snapshot. Reset then re-syncs the priced set and returns the portfolio view. Market data keeps running.
- `GET /api/portfolio/history` reads every row inside one read transaction and returns `downsample_by_time` output as `{"snapshots": [{total_value, recorded_at}]}`.
- `Portfolio.cleanup_snapshots` deletes the complement of `keep_ids` from `portfolio_snapshots` only, in one transaction. A second run deletes 0.
- The lifespan starts the `snapshot-recorder` (every `SNAPSHOT_SECONDS`, first run after one interval) and `snapshot-cleanup` (runs at startup, then every `CLEANUP_SECONDS`) tasks. On shutdown it cancels and awaits both before `source.stop()`.

## Task Commits

1. **Task 1: Trade and periodic snapshots** - RED `9f6f393` (test), GREEN `a9a4561` (feat)
2. **Task 2: Reset and history routes** - RED `7d09181` (test), GREEN `e30909a` (feat)
3. **Task 3: Cleanup and lifespan tasks** - RED `16a8884` (test), GREEN `9feadc7` (feat)

## TDD Notes

- **Task 1 RED:** 6 of 7 new tests failed with `AttributeError: 'Portfolio' object has no attribute 'record_snapshot'` or with an empty snapshot table after a trade. Both failures mean the behavior was missing. `test_a_rejected_trade_records_no_snapshot` passed at RED as expected, because nothing wrote snapshots yet. It is a guard that stays meaningful after GREEN.
- **Task 2 RED:** all 7 tests failed on `404` for the missing `/reset` and `/history` routes.
- **Task 3 RED:** all 7 tests failed. Four cleanup tests raised AttributeError because `cleanup_snapshots` did not exist. Monkeypatching the missing `app.main.SNAPSHOT_SECONDS` raised AttributeError. `test_cleanup_runs_at_startup` failed its wait assertion.
- No REFACTOR commits were needed.

## Files Created/Modified
- `backend/app/services/portfolio.py` - adds `_record_snapshot`, `_snapshot_unit`, `_cleanup_unit`, `_history_unit` and `_reset_unit`; `_trade_unit` now takes `prices`; adds `Portfolio.record_snapshot/reset/get_history/cleanup_snapshots` and a module `log`
- `backend/app/api/portfolio.py` - adds `POST /reset` (with `require_same_origin`) and `GET /history`
- `backend/app/main.py` - adds `SNAPSHOT_SECONDS`/`CLEANUP_SECONDS`; the lifespan owns `app.state.background_tasks`; tasks stop before the source
- `backend/tests/services/test_snapshot_service.py` - tests for trade, periodic, unpriced, precision and cleanup snapshots
- `backend/tests/api/test_reset_history.py` - tests for reset, the Origin guard, the trade-vs-reset race and history
- `backend/tests/test_app.py` - tests for the lifespan interval, cleanup at startup and shutdown ordering

## Decisions Made
- The trade snapshot uses a `_price_map()` taken on the loop, under the lock, right after the fill is read. The snapshot and the fill therefore see the same cache state.
- `reset()` calls `get_portfolio()` before releasing the lock, so a trade queued behind the reset cannot leak into the reset response.
- `_reset_unit` deletes from a fixed tuple of table names. The f-string SQL only interpolates those constants, and the user id is a bound parameter.

## Deviations from Plan

None. The plan was executed as written. The one small choice beyond it is that `reset()` returns the view while still inside the lock. This only tightens the contract the plan describes.

## Issues Encountered
- Ruff's isort rule (I001) wanted the blank lines after the import block normalized once the section-divider comment was added. `ruff check --fix` fixed it.
- A `main.py` docstring line was 101 characters long. I shortened it.

## Known Stubs
None.

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- The Phase 1 backend API is now complete: portfolio, trade, watchlist, reset, history, snapshots and cleanup. 294 backend tests pass and ruff is clean.
- The frontend can rely on `GET /api/portfolio/history` for the P&L chart and `POST /api/portfolio/reset` for the header reset button. Reset needs a same-origin request or no Origin header.
- Tests using the shared `running_app` fixture now also run the startup cleanup task concurrently. It only thins rows older than a day, so tests that insert old snapshots after startup should expect that a cleanup may run once.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 5 key files exist; all 6 task commits are ancestors of HEAD; `pytest -q tests` (294 passed) and `ruff check` / `ruff format --check` on app and tests exit 0; every task acceptance grep meets its threshold.
