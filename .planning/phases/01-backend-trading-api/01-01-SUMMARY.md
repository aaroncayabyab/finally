---
phase: 01-backend-trading-api
plan: 01
subsystem: api
tags: [fastapi, sqlite, begin-immediate, asyncio-to-thread, decimal, pydantic]

requires:
  - phase: market-data (pre-GSD)
    provides: PriceCache, MarketDataSource.set_tickers, normalize_ticker, init_db/connect, priced_tickers
provides:
  - POST /api/portfolio/trade (buy and sell, PLAN.md §8 response shape)
  - Portfolio service (single write path, asyncio.Lock, to_thread units, post-commit priced-set sync)
  - trading.apply_trade Decimal trade rules and TradeResult
  - transaction() / read_transaction() helpers (BEGIN IMMEDIATE / deferred BEGIN)
  - TradeRejected (400) and NotOnWatchlist (404) domain errors
  - TradeRequest / WatchlistAddRequest / Ticker request schemas
  - api_router package mounted in main.py
  - FINALLY_DB_PATH, seed_defaults, PLAN-order watchlist reads, PRAGMA user_version = 1
  - autouse isolate_db test fixture
affects: [01-02, 01-03, 01-04, 01-05, 01-06, 01-07, chat]

actuals:
  tokens: 4750
  tasks: 2
  commits: 3
plan_head_before: 19833a4c9d661dcf8bf2e8c04be42e32c91f236c
plan_head_after: 4b1efa6d4f0c6109e15e20f350c6122a1d902d21

tech-stack:
  added: []
  patterns:
    - "Service-owned writes: route -> Portfolio (asyncio.Lock) -> asyncio.to_thread(unit) -> transaction() -> functional-core rule -> commit -> set_tickers on the loop"
    - "Decimal arithmetic in trade rules, float only at the SQLite/JSON edge; REAL read back via Decimal(str(v))"
    - "Module-global unit-of-work functions (_trade_unit) looked up at call time so tests can monkeypatch them"
    - "database.DB_PATH read at call time; never from-imported"

key-files:
  created:
    - backend/app/errors.py
    - backend/app/services/trading.py
    - backend/app/services/portfolio.py
    - backend/app/api/__init__.py
    - backend/app/api/schemas.py
    - backend/app/api/portfolio.py
  modified:
    - backend/app/database/__init__.py
    - backend/app/main.py
    - backend/tests/conftest.py
    - backend/tests/test_app.py
    - backend/tests/test_database.py

key-decisions:
  - "Fill price is Decimal(str(round(cache price, 2))), the SSE display value; a missing, non-finite or non-positive price raises TradeRejected"
  - "Portfolio re-syncs the priced set unconditionally after every committed trade (idempotent set difference)"
  - "seed_defaults is the single definition of the default account; init_db calls it only when the default user is missing (never re-seeds)"
  - "lifespan reads priced_tickers through asyncio.to_thread before starting the source"

patterns-established:
  - "Pattern: every mutation is one asyncio.to_thread unit inside Portfolio under its lock; MarketDataSource methods only on the event loop"
  - "Pattern: watchlist ordering is ORDER BY added_at, rowid"

requirements-completed: [FOUND-02, FOUND-03, FOUND-04, FOUND-06, FIX-01, PORT-02, PORT-03, PORT-04, PORT-05]

coverage:
  - id: D1
    description: "A buy then a sell over POST /api/portfolio/trade change cash, positions and trades and return the PLAN.md §8 trade shape, filling at the cent-rounded cached price"
    requirement: PORT-02
    verification:
      - kind: integration
        ref: "backend/tests/test_app.py#test_buy_then_sell_round_trip_over_http"
        status: pass
    human_judgment: false
  - id: D2
    description: "Trades run in one BEGIN IMMEDIATE transaction on a worker thread through Portfolio, and the priced set is re-synced on the loop after commit"
    requirement: FOUND-02
    verification:
      - kind: integration
        ref: "backend/tests/test_app.py#test_buy_then_sell_round_trip_over_http"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_transaction_rolls_back_every_statement_on_error"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_transaction_in_a_worker_thread_uses_the_patched_path"
        status: pass
    human_judgment: false
  - id: D3
    description: "FINALLY_DB_PATH overrides the database location and every test is isolated from db/finally.db"
    requirement: FOUND-04
    verification:
      - kind: unit
        ref: "backend/tests/test_database.py#test_finally_db_path_overrides_the_location"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_every_test_is_isolated_from_the_developer_database"
        status: pass
    human_judgment: false
  - id: D4
    description: "Fresh databases seed the watchlist in PLAN.md order through seed_defaults, same-second adds keep insertion order, init_db never re-seeds, user_version is 1, init_db logs the path"
    requirement: FIX-01
    verification:
      - kind: unit
        ref: "backend/tests/test_database.py#test_fresh_database_is_created_and_seeded"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_same_second_watchlist_adds_keep_insertion_order"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_seed_defaults_restores_cash_and_plan_order_watchlist"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_init_is_idempotent_and_never_reseeds"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_schema_version_is_stamped"
        status: pass
      - kind: unit
        ref: "backend/tests/test_database.py#test_init_db_logs_the_database_path"
        status: pass
    human_judgment: false

duration: 3min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 01: Trade Tracer and Database Foundation Summary

**POST /api/portfolio/trade wired end-to-end through a locked Portfolio service, an asyncio.to_thread BEGIN IMMEDIATE unit and Decimal trade rules, plus a FINALLY_DB_PATH-configurable, test-isolated database that seeds in PLAN.md order with user_version 1**

## Performance

- **Duration:** about 3 min of execution time, measured from the recorded start after context loading
- **Started:** 2026-12-15T15:22:14Z
- **Completed:** 2026-12-15T15:25:02Z
- **Tasks:** 2
- **Files modified:** 11 (6 created, 5 modified)

## Accomplishments
- A real buy and sell travel HTTP route → `TradeRequest` → `Portfolio.trade` (asyncio.Lock) → `asyncio.to_thread(_trade_unit)` → `transaction()` (`BEGIN IMMEDIATE`) → `trading.apply_trade` → commit → `set_tickers(watchlist ∪ positions)` on the loop
- Fills at `round(cached price, 2)`, so the fill is the price the SSE stream showed (190.126 fills at 190.13)
- `transaction()` / `read_transaction()` helpers with explicit `isolation_level=None` transactions; legacy `connect()` untouched
- Database location configurable via `FINALLY_DB_PATH`; autouse `isolate_db` fixture keeps every test off the developer database
- `seed_defaults` is the only definition of the default account; watchlist reads `ORDER BY added_at, rowid`; `PRAGMA user_version = 1`; `init_db` logs `Database: <path>`
- Suite: 102 pre-existing tests plus 9 new = 111 passed; `ruff check` and `ruff format --check` clean

## Task Commits

1. **Task 1: End-to-end trade (tracer)** - `6be6405` (feat)
2. **Task 2: Database foundation** - RED `d57d805` (test), GREEN `4b1efa6` (feat); no refactor needed

## TDD Gate Compliance (Task 2)

- **RED:** `d57d805`. `pytest tests/test_database.py --junitxml` exited 1 with 8 of 16 failing. The classifier returned `RED_EVIDENCE_OK` (`target_test_failed`, target `tests.test_database#test_schema_version_is_stamped`, `assert 0 == 1`). Semantic assessment: every failure was an assertion, or an `AttributeError` raised inside a test body for a name the plan adds (`seed_defaults`, `_resolve_db_path`), all on planned behavior. There were no collection, import or fixture faults. The rollback test failed only on its PLAN-order watchlist assertion, because rollback itself already worked from Task 1.
- **Already green at RED (invariants, documented):** `test_transaction_in_a_worker_thread_uses_the_patched_path` passed before Task 2 because Task 1 had already delivered `transaction()` with a call-time `DB_PATH` read. It is the assumption-delta invariant test: it guards against a later module binding the path at import time. The plan's "each new test fails before the implementation" criterion is therefore met by 8 of 9 new tests.
- **GREEN:** `4b1efa6`, all 111 tests pass.
- **REFACTOR:** none needed.

## Files Created/Modified
- `backend/app/errors.py` - `TradeRejected` (400) and `NotOnWatchlist` (404) domain errors
- `backend/app/services/trading.py` - `Side`, `Q4`/`CENT`/`DUST`, `TradeResult`, `apply_trade` (Decimal rules, parameterized SQL)
- `backend/app/services/portfolio.py` - `_trade_unit`, `Portfolio` (lock, cache read on loop, to_thread unit, `_sync_priced_tickers`)
- `backend/app/api/schemas.py` - `Ticker`, `TradeRequest` (strict, >0, ≤4 dp, `extra="forbid"`), `WatchlistAddRequest`
- `backend/app/api/portfolio.py` - `POST /api/portfolio/trade`, no SQL in the route
- `backend/app/api/__init__.py` - `api_router`
- `backend/app/main.py` - lifespan builds `app.state.portfolio`, starts the source via `to_thread(priced_tickers)`, includes `api_router`
- `backend/app/database/__init__.py` - `transaction`, `read_transaction`, `_resolve_db_path`, `SCHEMA_VERSION`, `seed_defaults`, `log`, rowid ordering
- `backend/tests/conftest.py` - autouse `isolate_db`
- `backend/tests/test_app.py` - `test_buy_then_sell_round_trip_over_http`
- `backend/tests/test_database.py` - 8 new tests, PLAN-order assertion tightened

## Decisions Made
- `Portfolio.trade` also rejects a non-finite cached price (`fill.is_finite()`), as well as a missing or non-positive one. This is a defensive addition inside the planned "no usable price" rule.
- The tracer test stops the simulator and then pins a price, so the fill value is deterministic. `stop()` is idempotent at lifespan shutdown.

## Deviations from Plan

None. The plan executed as written. The minor items noted under Decisions stay within the planned rules.

## Issues Encountered
- Ruff format reflowed two `conn.execute` calls in `trading.py` and flagged one long docstring line in `portfolio.py`. Both were fixed before the Task 1 commit.

## Known Stubs
None.

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- Plans 01-05, 01-06 and 01-07 can import `TradeRejected`, `NotOnWatchlist`, `transaction`, `read_transaction`, `seed_defaults`, `Portfolio`, `TradeRequest`, `WatchlistAddRequest` and `api_router` under the exact names in the plan's interfaces block.
- Interim state: `TradeRejected` is not mapped to HTTP 400 yet, and a FastAPI validation error still returns the default list `detail`. Plan 01-05 owns the error handlers and the `Depends(get_portfolio)` swap. Until then, a rejected trade over HTTP surfaces as a 500.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 6 created source files and the SUMMARY exist; commits 6be6405, d57d805, 4b1efa6 are ancestors of HEAD; plan verification re-run: 111 passed, ruff check and format clean; all task acceptance-criteria greps pass.
