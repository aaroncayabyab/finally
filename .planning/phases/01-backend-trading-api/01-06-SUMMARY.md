---
phase: 01-backend-trading-api
plan: 06
subsystem: api
tags: [fastapi, sqlite, decimal, asyncio-to-thread, watchlist, valuation]

requires:
  - phase: 01-backend-trading-api (01-01)
    provides: Portfolio service, transaction()/read_transaction(), trade route, NotOnWatchlist, WatchlistAddRequest
  - phase: 01-backend-trading-api (01-05)
    provides: "{detail: str} error contract, require_same_origin (D-01), api_router before the /api catch-all, tests/api fixtures"
provides:
  - GET /api/portfolio (PLAN.md §8 shape, null valuation for unpriced holdings)
  - GET /api/watchlist, POST /api/watchlist, DELETE /api/watchlist/{ticker}
  - app/services/valuation.py (PositionRow, PortfolioView, value_portfolio, read_holdings) for plan 01-07 snapshots
  - Portfolio.get_portfolio / get_watchlist / add_to_watchlist / remove_from_watchlist / _price_map / _entry
  - sync_priced_tickers reads the database off the event loop; Portfolio._sync_priced_tickers delegates to it
affects: [01-07, frontend, chat]

actuals:
  tokens: 8400
  tasks: 3
  commits: 7
plan_head_before: 8235646c2850a085cd4623a25e48d9e2664f97e2
plan_head_after: 1bc7386

tech-stack:
  added: []
  patterns:
    - "Read path: asyncio.to_thread(read unit in read_transaction()) for the database, then cache reads and valuation on the loop, no lock"
    - "Watchlist writes: Portfolio lock -> to_thread(INSERT OR IGNORE / rowcount-checked DELETE) -> sync_priced_tickers -> respond"
    - "Wire prices are round(price, 2), the exact SSE value; missing prices are null, never 0"

key-files:
  created:
    - backend/app/services/valuation.py
    - backend/app/api/watchlist.py
    - backend/tests/services/test_valuation.py
    - backend/tests/api/test_portfolio_read.py
    - backend/tests/api/test_watchlist.py
  modified:
    - backend/app/services/portfolio.py
    - backend/app/services/pricing.py
    - backend/app/api/portfolio.py
    - backend/app/api/__init__.py

key-decisions:
  - "Position unrealized_pnl = market_value - cent-rounded cost basis, so a position priced at its average cost always shows 0.00"
  - "Any unpriced holding makes total_value and top-level unrealized_pnl null (a partial total would understate the account)"
  - "GET /api/portfolio and GET /api/watchlist take no Portfolio lock; consistency comes from one read transaction and one ticker-list read"
  - "_price_map uses the trade-fill rule: round to cents, drop non-finite or non-positive prices"

patterns-established:
  - "Pattern: watchlist mutations re-sync watchlist ∪ positions before responding, under the Portfolio lock"
  - "Pattern: valuation is a pure Decimal functional core fed cent-rounded prices; plan 01-07 snapshots reuse value_portfolio"

requirements-completed: [PORT-01, PORT-08, WATCH-01, WATCH-02, WATCH-03, WATCH-04, FOUND-06, SNAP-02]

coverage:
  - id: D1
    description: "GET /api/portfolio returns the PLAN.md §8 shape and example values, all cash on a fresh account, and cent-rounded current prices"
    requirement: PORT-01
    verification:
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_plan_example_over_http"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_fresh_portfolio_is_all_cash"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_current_price_is_the_cent_rounded_sse_price"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_plan_example_is_reproduced_exactly"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_quantity_and_avg_cost_are_reported_to_four_places_half_up"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_market_value_rounds_half_up_to_cents"
        status: pass
    human_judgment: false
  - id: D2
    description: "A held ticker with no cached price is valued null (never $0 or avg cost), and the portfolio totals are null"
    requirement: SNAP-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_unpriced_position_is_null_and_totals_are_null"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_held_ticker_without_a_price_is_null_not_zero"
        status: pass
    human_judgment: false
  - id: D3
    description: "GET /api/watchlist lists tickers in watchlist order with SSE-identical prices, nulls when uncached, and {tickers: []} when empty"
    requirement: WATCH-01
    verification:
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_defaults_are_listed_in_plan_order_with_cached_prices"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_prices_match_the_sse_event_and_come_from_one_entry"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_watched_ticker_without_a_cache_entry_has_null_prices"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_empty_watchlist_and_empty_stream"
        status: pass
    human_judgment: false
  - id: D4
    description: "POST /api/watchlist normalizes, returns the entry, is a no-op when already watched (also concurrently), rejects bad tickers (422) and foreign Origins (403), has no size cap, and returns null prices before a Massive-like first poll"
    requirement: WATCH-02
    verification:
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_add_normalizes_returns_the_entry_and_appends"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_concurrent_adds_of_one_ticker_leave_one_row"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_cross_origin_add_is_rejected_and_adds_nothing"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_there_is_no_watchlist_size_cap"
        status: pass
      - kind: unit
        ref: "backend/tests/api/test_watchlist.py#test_add_before_the_first_poll_returns_null_prices"
        status: pass
    human_judgment: false
  - id: D5
    description: "DELETE /api/watchlist/{ticker} returns 204, then 404 with the PLAN detail; concurrent deletes give one 204 and one 404; 422 and D-01 403 change nothing"
    requirement: WATCH-04
    verification:
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_delete_twice_is_204_then_404"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_concurrent_deletes_return_one_204_and_one_404"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_cross_origin_delete_is_rejected_and_removes_nothing"
        status: pass
    human_judgment: false
  - id: D6
    description: "Every write re-syncs the priced set to watchlist ∪ positions after commit: a removed but held ticker keeps streaming until sold, dust-closed positions stop being priced, and the sync's database read runs on a worker thread"
    requirement: FOUND-06
    verification:
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_removed_but_held_ticker_keeps_streaming_until_sold"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_dust_closed_position_stops_being_priced"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_watchlist.py#test_selling_the_last_share_keeps_only_watched_tickers_priced"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_sync_reads_the_database_on_a_worker_thread"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_portfolio_writes_sync_through_the_pricing_service"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 06: Portfolio Read and Watchlist Routes Summary

**GET /api/portfolio valued by a pure Decimal `value_portfolio` that returns null (never $0) for unpriced holdings, plus GET/POST/DELETE /api/watchlist through the locked Portfolio service, which re-syncs watchlist ∪ positions after every commit with its database read off the event loop.**

## Performance

- **Duration:** about 4 min, measured from the recorded start after context loading
- **Started:** 2026-12-15T15:40:59Z
- **Completed:** 2026-12-15T15:45:22Z
- **Tasks:** 3
- **Files modified:** 9 (5 created, 4 modified)

## Accomplishments
- `app/services/valuation.py`: `PositionRow`, `PortfolioView`, `value_portfolio` and `read_holdings`, the names plan 01-07 imports. Reproduces the PLAN.md §8 example exactly. Money and percent are half-up to cents, quantity and avg_cost to 4 dp
- `GET /api/portfolio`: holdings come from one `read_transaction()` on a worker thread, and prices from the cache on the loop at `round(price, 2)`, the SSE value
- `GET /api/watchlist` lists tickers in watchlist order, and `POST` returns the single entry (priced at once by the simulator, null under a source that has not polled yet). `DELETE` returns 204, or 404 `"PYPL is not on the watchlist"`, or 422 for a malformed path ticker. POST and DELETE carry the D-01 Origin guard
- `sync_priced_tickers` reads the database through `asyncio.to_thread`, and `Portfolio._sync_priced_tickers` now delegates to it, so trades and watchlist changes share one sync path
- Suite: 238 baseline + 35 new = 273 passed; `ruff check` and `ruff format --check` clean

## Task Commits

1. **Task 1: Null-propagating portfolio valuation**: RED `8edc14b` (test), GREEN `8b79cc1` (feat), REFACTOR `cc92188` (refactor)
2. **Task 2: GET /api/portfolio and off-loop priced-set sync**: RED `d034564` (test), GREEN `9504b14` (feat)
3. **Task 3: Watchlist routes through Portfolio**: RED `325e43d` (test), GREEN `1bc7386` (feat)

## TDD Evidence

All RED records were captured as pytest JUnit XML and checked with `gsd-tools check tdd-red-evidence`.
- **Task 1 RED:** the target `tests.services.test_valuation#test_plan_example_is_reproduced_exactly` failed with ModuleNotFoundError for `app.services.valuation`. The error was raised inside the test body, because the module was imported per test so collection succeeded. Classifier: RED_EVIDENCE_OK. Semantic assessment: the target ran and failed because the valuation feature did not exist. Once GREEN passed, the REFACTOR commit moved the imports back to module level.
- **Task 2 RED:** `test_fresh_portfolio_is_all_cash` failed with `404 == 200` (route missing). `test_sync_reads_the_database_on_a_worker_thread` failed because the recorder saw `MainThread`. Classifier: RED_EVIDENCE_OK for both. Semantic assessment: each failed on its planned assertion.
- **Task 3 RED:** `test_delete_twice_is_204_then_404` failed with `404 == 204` (the routes were missing, so the JSON catch-all answered). Classifier: RED_EVIDENCE_OK. 18 of 19 tests were red. `test_selling_the_last_share_keeps_only_watched_tickers_priced[False]` already passed, because 01-01's trade sync covered that case. It stays as a guard.

## Files Created/Modified
- `backend/app/services/valuation.py`: pure valuation core and `read_holdings`
- `backend/app/services/portfolio.py`: `_holdings_unit`, `_add_watch_unit`, `_remove_watch_unit`, `get_portfolio`, `get_watchlist`, `add_to_watchlist`, `remove_from_watchlist`, `_entry`, `_price_map`; sync delegates to the pricing service
- `backend/app/services/pricing.py`: `sync_priced_tickers` reads through `asyncio.to_thread`
- `backend/app/api/portfolio.py`: `GET /api/portfolio` (`read_portfolio`)
- `backend/app/api/watchlist.py`: watchlist router
- `backend/app/api/__init__.py`: includes the watchlist router in `api_router`
- `backend/tests/services/test_valuation.py`, `backend/tests/api/test_portfolio_read.py`, `backend/tests/api/test_watchlist.py`: 35 tests

## Decisions Made
- A position's unrealized P&L is `market_value - round_half_up(quantity * avg_cost, cents)`. Rounding the plan's literal difference `market_value - quantity * avg_cost` could show 0.01 of P&L on a position priced exactly at its average cost (0.5 shares at 0.01). This way both sides are in cents, and the PLAN.md §8 example is unchanged.
- One unpriced holding makes both totals null. A partial total would understate the account.
- The read endpoints take no lock. The portfolio is read in one deferred read transaction, and the watchlist is read once as a ticker list, with the cache read on the loop.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Annotated dependencies instead of `= Depends(get_portfolio)`**
- **Found during:** Tasks 2 and 3
- **Issue:** The plan's `portfolio: Portfolio = Depends(get_portfolio)` fails ruff B008, which the plan's verification requires (the 01-05 convention)
- **Fix:** `portfolio: Annotated[Portfolio, Depends(get_portfolio)]`, same behavior
- **Files modified:** backend/app/api/portfolio.py, backend/app/api/watchlist.py
- **Verification:** ruff clean; route tests pass
- **Committed in:** 9504b14, 1bc7386

**2. [Rule 1 - Bug] P&L of a position priced at its cost could round to 0.01**
- **Found during:** Task 1
- **Issue:** Quantizing `market_value - quantity * avg_cost` mixes a cent-rounded value with an unrounded cost basis
- **Fix:** Round the cost basis to cents before subtracting
- **Files modified:** backend/app/services/valuation.py
- **Verification:** `test_market_value_rounds_half_up_to_cents` (P&L 0.0) and the PLAN.md §8 example both pass
- **Committed in:** 8b79cc1

**3. [Rule 2 - Missing Critical] `_price_map` also drops non-finite prices**
- **Found during:** Task 2
- **Issue:** The plan's rule ("omits entries whose rounded price is not positive") would let `inf` through. The trade fill already rejects non-finite prices
- **Fix:** `math.isfinite(price) and price > 0`
- **Files modified:** backend/app/services/portfolio.py
- **Committed in:** 9504b14

---

**Total deviations:** 3 auto-fixed (1 blocking, 1 bug, 1 missing critical)
**Impact on plan:** All three keep the planned contract. No scope creep.

## Issues Encountered
None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Plan 01-07 can import `value_portfolio`, `read_holdings`, `PositionRow` and `PortfolioView` from `app.services.valuation`, and `Portfolio._price_map()`, to record snapshots. A null `total_value` means at least one holding is unpriced.
- The frontend has every read and watchlist endpoint it needs for the portfolio and watchlist panels.

## Self-Check: PASSED

- All 5 created files exist. All 7 plan commits (8edc14b, 8b79cc1, cc92188, d034564, 9504b14, 325e43d, 1bc7386) are ancestors of HEAD.
- Acceptance criteria re-run, each PASS: `def value_portfolio` 1, `def read_holdings` 1, `asyncio.to_thread` in pricing.py 1, `value_portfolio(` in portfolio.py 1, `sync_priced_tickers(` in portfolio.py 3, `status_code=204` in watchlist.py 2, `require_same_origin` in watchlist.py 3, `INSERT OR IGNORE INTO watchlist` 1, `is not on the watchlist` 1. test_watchlist.py has 279 lines (minimum 100).
- Plan verification: `pytest -q tests` 273 passed; `ruff check app tests` and `ruff format --check app tests` clean.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*
