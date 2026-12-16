---
phase: 01-backend-trading-api
plan: 04
subsystem: testing
tags: [pytest, sqlite, begin-immediate, decimal, asyncio, to_thread, concurrency, sse]

requires:
  - phase: 01-backend-trading-api (plan 01-01)
    provides: "apply_trade, TradeResult, Portfolio, _trade_unit, transaction() with BEGIN IMMEDIATE"
  - phase: 01-backend-trading-api (plan 01-03)
    provides: "the wave-1 base (snapshot math); no direct use"
provides:
  - "backend/tests/services/test_trading.py: 17 tests that pin every PLAN.md §8 trade rule and the PORT-05 fill rule"
  - "backend/tests/services/test_concurrency.py: FOUND-02 proofs (service and database layers) and a FOUND-03 loop-lag and SSE proof"
  - "A running_app-style lifespan fixture inside test_concurrency.py"
affects: [01-05, 01-07, phase-03-chat]

actuals:
  tokens: 3600
  tasks: 2
  commits: 2
plan_head_before: ab026ea548ecb4754a125085363ec48a2513f323
plan_head_after: 99bd4d3

tech-stack:
  added: []
  patterns:
    - "Rejection tests snapshot the whole account (cash, positions, trades) before and after pytest.raises and assert equality"
    - "Thread-level concurrency tests release all workers through a threading.Barrier, so the transactions really overlap"
    - "Responsiveness tests monkeypatch the module global _trade_unit with a signature-agnostic slow wrapper and sample loop.time() every 10 ms"

key-files:
  created:
    - backend/tests/services/test_trading.py
    - backend/tests/services/test_concurrency.py
  modified: []

key-decisions:
  - "No production change was needed: the plan 01-01 apply_trade and Portfolio passed every new test, so trading.py is unchanged"
  - "The weighted-average concurrency test compares avg_cost with pytest.approx(104.5, abs=1e-9): a repeating Decimal average such as 101.333… is stored as a float, so the end value can differ from 104.5 in the 15th digit. A lost update would differ by at least 0.05"
  - "Thread-level tests use a threading.Barrier before transaction(), so the 20 transactions start together and a deferred BEGIN fails reliably"

patterns-established:
  - "Mutation-check concurrency and rounding tests once locally (ROUND_HALF_EVEN, no DUST delete, deferred BEGIN, inline unit of work) and record the outcome in the SUMMARY"

requirements-completed: [FOUND-02, FOUND-03, PORT-02, PORT-03, PORT-04, PORT-05, PORT-06]

coverage:
  - id: D1
    description: "Buys debit cash and update the weighted average cost; identical buys record two trade rows"
    requirement: PORT-04
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_buy_debits_cash_and_opens_a_position"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_buys_update_the_weighted_average_cost"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_weighted_average_with_fractional_quantities"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_identical_buys_are_never_deduplicated"
        status: pass
    human_judgment: false
  - id: D2
    description: "Exact-cash buys succeed and leave 0.00; one cent short is rejected with 'Insufficient cash' and changes nothing; cost rounds half-up to the cent; 4-dp quantities store exactly"
    requirement: PORT-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_buy_with_exactly_all_cash_succeeds_and_leaves_zero"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_buy_one_cent_short_is_rejected_and_changes_nothing"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_cost_rounds_half_up_to_the_cent"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_four_decimal_quantity_is_stored_exactly"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_portfolio_rejection_for_insufficient_cash_changes_nothing"
        status: pass
    human_judgment: false
  - id: D3
    description: "Sells (including at a loss) credit cash and keep avg_cost; selling everything or 0.1+0.2-0.3 leaves no position row; overselling or selling with no position is rejected with 'Insufficient shares' and writes nothing"
    requirement: PORT-03
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_sell_at_a_loss_keeps_the_average_cost_and_credits_cash"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_selling_the_whole_position_deletes_it"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_fractional_buys_then_full_sell_leave_no_dust_position"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_selling_more_than_held_is_rejected_and_changes_nothing"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_selling_with_no_position_is_rejected_and_writes_no_row"
        status: pass
    human_judgment: false
  - id: D4
    description: "The fill is round(cached price, 2), the price the SSE event shows; a price that rounds to 0.00 or a missing price is rejected with 'No price available for AAPL'"
    requirement: PORT-05
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_fill_is_the_cent_rounded_price_the_stream_shows"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_a_price_that_rounds_to_zero_is_rejected"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_a_ticker_with_no_cached_price_is_rejected"
        status: pass
    human_judgment: false
  - id: D5
    description: "Overlapping trades apply one at a time: 20 gathered Portfolio buys and 20 lock-free threads on transaction() each fill exactly 5 of 20 against $1,000; concurrent buys at 100..109 end at avg_cost 104.5"
    requirement: FOUND-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_concurrency.py#test_overlapping_portfolio_buys_never_overdraw_cash"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_concurrency.py#test_begin_immediate_alone_serializes_overlapping_buys"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_concurrency.py#test_concurrent_buys_compute_the_average_from_committed_state"
        status: pass
    human_judgment: false
  - id: D6
    description: "A 1 s database unit of work on a worker thread keeps event-loop lag under 0.2 s while the SSE stream delivers a retry chunk and 2 data events"
    requirement: FOUND-03
    verification:
      - kind: integration
        ref: "backend/tests/services/test_concurrency.py#test_slow_database_work_does_not_stall_the_loop_or_the_stream"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 04: Trade Rules and Concurrency Proofs Summary

**21 tests pin every PLAN.md §8 trade rule (exact cash, one cent short, half-up cents, dust, sells at a loss, the cent-rounded SSE fill) and prove that BEGIN IMMEDIATE alone serializes 20 overlapping buys, and that a 1 s database unit on a worker thread never stalls the loop or the SSE stream. Each test was mutation-checked.**

## Performance

- **Duration:** about 4 min (2026-12-15T15:33:12Z to 15:36Z, after context loading)
- **Started:** 2026-12-15T15:33:12Z
- **Completed:** 2026-12-15T15:36:00Z
- **Tasks:** 2
- **Files modified:** 2 (both created)

## Accomplishments
- `test_trading.py` has 17 tests, at least one for each behavior bullet in Task 1. Every rejection compares cash, positions and trades before and after the rejected trade, so a partial write would fail the test.
- `test_concurrency.py` (4 tests) proves FOUND-02 at both layers. Through Portfolio, the asyncio.Lock path fills exactly 5 of 20 buys and rejects 15 with "Insufficient cash". With 20 raw threads on `transaction()`, released together by a Barrier and with no asyncio lock, the result is the same 5 fills, cash 50.0 and 5 trade rows. Ten concurrent buys at fills 100..109 end at quantity 10 and avg_cost 104.5.
- FOUND-03: with `_trade_unit` slowed to 1 s, the largest loop-lag gap is under 0.2 s. `read_stream` returns a retry chunk and 2 data events while the trade task is still running, and the trade then completes.
- The suite went from 169 to 190 passing tests. `ruff check` and `ruff format --check` are clean on `app` and `tests`.

## Task Commits

1. **Task 1: Exhaustive trade-rule tests for apply_trade and Portfolio.trade** - `a60c13e` (test)
2. **Task 2: Prove overlapping trades and a non-blocking event loop** - `99bd4d3` (test)

**Plan metadata:** recorded in the docs commit that follows this SUMMARY

## Mutation checks (acceptance criteria, each run once locally, source restored)

| Mutation | Result |
|---|---|
| `ROUND_HALF_UP` changed to `ROUND_HALF_EVEN` in `apply_trade` | `test_cost_rounds_half_up_to_the_cent` FAILED (1 failed, 16 passed) |
| `if new_qty < DUST:` changed to `if False:` (DUST delete removed) | `test_selling_the_whole_position_deletes_it` and `test_fractional_buys_then_full_sell_leave_no_dust_position` FAILED |
| `transaction()` default changed to `immediate=False` | `test_begin_immediate_alone_serializes_overlapping_buys` and `test_concurrent_buys_compute_the_average_from_committed_state` FAILED on 3 of 3 runs |
| `Portfolio.trade` runs `_trade_unit` inline instead of in `asyncio.to_thread` | `test_slow_database_work_does_not_stall_the_loop_or_the_stream` FAILED (the trade finished before the stream returned) |

`git status` was clean after each restore. `trading.py`, `database/__init__.py` and `portfolio.py` are unchanged by this plan.

## TDD Gate Compliance

These tasks are characterization tests. Plan 01-01 already implemented the rules, and the plan says "Each test must pass against the plan 01-01 implementation". The new tests were therefore green when first run, which is expected here and is not the unexpected-GREEN case. Because no defect turned up, there is no `feat`/`fix` GREEN commit. The mutation checks above take the place of the RED evidence: each failed for the intended reason when the guarded rule was broken. The orchestrator did not pass TDD_MODE=true, so the MVP+TDD runtime gate was not active.

## Files Created/Modified
- `backend/tests/services/test_trading.py`: rule tests on `apply_trade` inside `transaction()`, plus Portfolio fill and price-rejection tests on a non-ticking simulator
- `backend/tests/services/test_concurrency.py`: tests for gathered Portfolio buys, 20 lock-free threads with a Barrier, the concurrent weighted average, and lifespan loop lag with SSE

## Decisions Made
- No production change: every test passed against the plan 01-01 code, so `apply_trade`'s signature and messages remain exactly as they were.
- The concurrent average uses `pytest.approx(104.5, abs=1e-9)`, because a repeating average is stored as a float. A lost update would differ by at least 0.05, so the check is still strict.
- A `threading.Barrier` makes the thread-level transactions overlap, which makes the deferred-BEGIN mutation fail reliably rather than by chance.
- Two Portfolio tests go beyond the plan's bullets: an insufficient-cash rejection through Portfolio, and a `len(samples) > 50` check that the lag probe actually ran throughout the unit of work.

## Deviations from Plan

None. The plan executed as written.

## Issues Encountered
- Ruff flagged one line in `test_trading.py` at 102 characters. It was wrapped before the Task 1 commit.

## Known Stubs
None.

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- Plans 01-05 and 01-07 and the Phase 3 chat executor can rely on these pinned behaviors: `apply_trade`'s messages and rounding, the BEGIN IMMEDIATE serialization, and the `_trade_unit` monkeypatch seam. The slow wrapper takes `*args, **kwargs`, so an extra argument from plan 01-07 keeps it working.
- No blockers.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*

## Self-Check: PASSED

Both created test files exist; commits a60c13e and 99bd4d3 are ancestors of HEAD; plan verification re-run: 190 passed, ruff check and format clean; acceptance greps: ThreadPoolExecutor=2, _trade_unit=2, "with transaction("=1; test_concurrency.py passed 3 consecutive runs.
