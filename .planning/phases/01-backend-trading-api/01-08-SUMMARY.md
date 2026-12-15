---
phase: 01-backend-trading-api
plan: 08
subsystem: api
tags: [fastapi, pydantic, decimal, validation, trading, gap-closure]

requires:
  - phase: 01-backend-trading-api
    provides: "apply_trade trade rules (01-04), TradeRequest validation and the trade route (01-05), Portfolio service (01-07)"
provides:
  - "MAX_QUANTITY = 1_000_000_000, defined once in app/services/trading.py"
  - "TradeRequest.quantity bounded by le=MAX_QUANTITY (oversize request -> 422, never 500)"
  - "apply_trade guard: quantity > MAX_QUANTITY -> TradeRejected before any account read or Decimal arithmetic"
  - "Regression tests at HTTP, apply_trade and Portfolio.trade level for oversize quantities and the cap boundary"
affects: [03-chat, chat-executor, phase-01-verification]

actuals:
  tokens: 2417
  tasks: 2
  commits: 3
plan_head_before: 8a408cfd748d2f69f1436a4323092834e20d5006
plan_head_after: 1a495a52cffcef9455ed66ddfaf9ed0db789572f

tech-stack:
  added: []
  patterns:
    - "Two-layer input bound: Pydantic Field(le=CONST) at the HTTP edge plus the same constant re-checked as a domain error at the top of the service function"
    - "A shared bound is defined in the service module and imported by the schema, so the two layers cannot drift"

key-files:
  created: []
  modified:
    - backend/app/services/trading.py
    - backend/app/api/schemas.py
    - backend/app/services/portfolio.py
    - backend/tests/api/test_trade_routes.py
    - backend/tests/services/test_trading.py

key-decisions:
  - "MAX_QUANTITY = 1,000,000,000 (int): 1000x what $10,000 can buy at a $0.01 fill, and quantity x fill stays inside Decimal's 28-digit context"
  - "An oversize quantity in apply_trade reuses the existing TradeRejected messages ('Insufficient cash' / 'Insufficient shares'), so Portfolio callers, including the Phase 3 chat executor, get a per-trade rejection"
  - "Fixed the input, not the symptom: no try/except around the arithmetic, no Decimal context change, no InvalidOperation handler"

patterns-established:
  - "Oversize-order prohibition: a quantity above the cap is rejected outright, never clamped or partially filled"

requirements-completed: [PORT-06, PORT-02]

coverage:
  - id: D1
    description: "An oversize trade quantity (1e24, 1e30, integer 10**24, cap + 0.0001), buy or sell, returns 422 with a 'quantity: ' str detail over HTTP and writes no trade row; the next valid buy returns 200"
    requirement: PORT-06
    verification:
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_malformed_trades_are_422[oversize-*]"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_oversize_quantity_is_422_naming_the_quantity"
        status: pass
    human_judgment: false
  - id: D2
    description: "Quantities at the cap (1000000000) and one step below (999999999.9999) pass validation and reach the 400 cash/share checks on both sides"
    requirement: PORT-06
    verification:
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_quantity_at_the_cap_passes_validation"
        status: pass
    human_judgment: false
  - id: D3
    description: "apply_trade rejects quantity > MAX_QUANTITY as TradeRejected before reading the account or doing Decimal arithmetic, even when cash would cover the order, and stays inside the Decimal context at the cap"
    requirement: PORT-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_oversize_quantity_is_rejected_before_decimal_arithmetic"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_quantity_one_step_above_the_cap_is_rejected_even_with_cash"
        status: pass
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_trade_arithmetic_at_the_cap_stays_inside_the_decimal_context"
        status: pass
    human_judgment: false
  - id: D4
    description: "Portfolio.trade (the Phase 3 chat executor path) raises TradeRejected for oversize Decimal quantities and the same Portfolio then executes a valid buy (lock and transaction released)"
    requirement: PORT-02
    verification:
      - kind: unit
        ref: "backend/tests/services/test_trading.py#test_portfolio_rejects_an_oversize_quantity_and_stays_usable"
        status: pass
    human_judgment: false

duration: 2min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 08: Oversize Trade Quantity Gap Closure (CR-01) Summary

**`MAX_QUANTITY = 1_000_000_000` enforced twice: `TradeRequest.quantity` gets `le=MAX_QUANTITY` (422 at the HTTP edge), and `apply_trade` checks it first and raises `TradeRejected`. A 1e24 or larger trade quantity now gets 422 instead of a 500 caused by `decimal.InvalidOperation`.**

## Performance

- **Duration:** about 2 min for the timed execution (16:39:50Z to 16:41:44Z), not counting the context reads beforehand
- **Started:** 2026-12-15T16:39:50Z
- **Completed:** 2026-12-15T16:41:44Z
- **Tasks:** 2/2
- **Files modified:** 5

## Accomplishments

- Closed the one gap in 01-VERIFICATION.md (CR-01). No well-formed trade quantity, on either side, produces a 500. The probe returns 400 at 1e9 and 422 at 1e20, 1e23, 5e23, 1e24 and 1e30, for buy and sell.
- Added a service-layer backstop. A caller that bypasses `TradeRequest` (the Phase 3 chat executor) gets `TradeRejected`, never `decimal.InvalidOperation`. A rejected oversize trade leaves the `Portfolio` usable.
- `MAX_QUANTITY` is defined once, in `app/services/trading.py`. `app/api/schemas.py` imports it, so the HTTP bound and the service bound cannot drift apart.
- All earlier PORT-06 truths still hold: 12345678.1234 returns 400, 0.0001 is accepted, and the malformed cases return 422.

## Task Commits

1. **Task 1 (tracer): oversize quantity rejected end to end**
   - RED: `1376d52` (test). Failing HTTP 1e24 buy case and service 1E+24 sell case
   - GREEN: `eb8e1fb` (fix). `MAX_QUANTITY`, the `apply_trade` guard and `le=MAX_QUANTITY`
2. **Task 2: pin the boundary on both sides, 1e24 and 1e30, the cap ± one step, and the Portfolio path.** `1a495a5` (test). Also includes the `Portfolio.trade` docstring.

**Plan metadata:** recorded in the SUMMARY commit that follows these task commits.

## TDD Evidence

**RED (Task 1):** `cd backend && .venv/bin/python -m pytest -q tests/api/test_trade_routes.py tests/services/test_trading.py -k oversize --junitxml=...` ran 2 tests: 2 failed, exit 1. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`, JUnit format, no report errors) for both targets:
- `tests.api.test_trade_routes#test_malformed_trades_are_422[oversize-1e24-buy]` failed with `assert 500 == 422` in `assert_detail`. The route returned 500 Internal Server Error.
- `tests.services.test_trading#test_oversize_quantity_is_rejected_before_decimal_arithmetic[sell-1E+24-Insufficient shares]` failed with `decimal.InvalidOperation` at `trading.py:78`, `(quantity * fill).quantize(CENT, ROUND_HALF_UP)`.
- Semantic assessment: both targets ran and failed on the planned behavior, for the reason CR-01 describes. There were no collection, import or fixture errors.

**GREEN (Task 1):** after `eb8e1fb`, the `-k oversize` run gave 2 passed, and both test files together gave 47 passed.

**Tracer gate:** `human_verify_mode` is end-of-phase and the tracer's `<verify>` is automated-only, so the verify step was re-run (2 passed, 47 passed) and expansion went ahead with no checkpoint.

**Task 2:** these tests pin behavior Task 1 introduced, so they passed when first run. `-k "oversize or cap"` gave 21 passed.

**Mutation check (Task 2):** I commented out the guard in `apply_trade` and ran `-k "oversize or cap"`: 6 failed, 15 passed. The failures were exactly the expected ones:
- `test_oversize_quantity_is_rejected_before_decimal_arithmetic`: all 4 cases (buy/sell × 1E+24/1E+30)
- `test_quantity_one_step_above_the_cap_is_rejected_even_with_cash`
- `test_portfolio_rejects_an_oversize_quantity_and_stays_usable`

The HTTP tests stayed green during the mutation because the `le=` bound still catches oversize requests. I restored the guard with `git checkout -- backend/app/services/trading.py` and confirmed it was back.

## Verification

Interpreter: the worktree's own venv, `backend/.venv`, created with `UV_CACHE_DIR="$TMPDIR/uv-cache" uv sync --frozen`. `python -c "import app; print(app.__file__)"` printed a path inside this worktree. The main checkout's venv was not used.

- `.venv/bin/python -m pytest -q tests/api/test_trade_routes.py tests/services/test_trading.py -k "oversize or cap"`: 21 passed, 45 deselected
- `.venv/bin/python -m pytest -q tests`: **315 passed** (baseline 294)
- `.venv/bin/ruff check app tests`: All checks passed!
- `.venv/bin/ruff format --check app tests`: 59 files already formatted
- Verifier probe: I ran a temporary test file, then deleted it. Quantities 1e9, 1e20, 1e23, 5e23, 1e24 and 1e30 were each sent as a buy and as a sell. 1e9 returned 400 ("Insufficient cash" / "Insufficient shares"). Every larger quantity returned 422, "quantity: Input should be less than or equal to 1000000000". 12 passed, and no request returned 500.
- Every acceptance-criteria grep for Tasks 1 and 2 passed. Counts: MAX_QUANTITY in trading.py 3, `le=MAX_QUANTITY` 1, `import MAX_QUANTITY` 1, `oversize` in the HTTP tests ≥1, `oversize` in the service tests 2, `1e30` 5, `oversize-1e24-sell` 1, `1E+30` 3, the Portfolio test definition 1, the cap test definition 1, MAX_QUANTITY in portfolio.py 2.

## Files Created/Modified

- `backend/app/services/trading.py`: the `MAX_QUANTITY` constant with a rationale comment, the first-statement oversize guard in `apply_trade`, and an extended docstring
- `backend/app/api/schemas.py`: imports `MAX_QUANTITY` and sets `Field(gt=0, le=MAX_QUANTITY, ...)` on `TradeRequest.quantity`; the docstring states the cap
- `backend/app/services/portfolio.py`: docstring change only. `Portfolio.trade` states the cap and the `apply_trade` backstop for callers that skip `TradeRequest`
- `backend/tests/api/test_trade_routes.py`: six new `oversize-*` ids in `test_malformed_trades_are_422`, plus `test_oversize_quantity_is_422_naming_the_quantity` (4 cases) and `test_quantity_at_the_cap_passes_validation` (4 cases)
- `backend/tests/services/test_trading.py`: an oversize section with `test_oversize_quantity_is_rejected_before_decimal_arithmetic` (4 cases), `test_quantity_one_step_above_the_cap_is_rejected_even_with_cash` and `test_trade_arithmetic_at_the_cap_stays_inside_the_decimal_context`, plus `test_portfolio_rejects_an_oversize_quantity_and_stays_usable`

## Decisions Made

- I followed the plan as written. MAX_QUANTITY is the plan's flagged value, 1,000,000,000. Pydantic's own message ("Input should be less than or equal to 1000000000") is kept, and the tests assert only the "quantity: " prefix.
- Task 2 is committed as `test(...)`. It is mostly tests, and the only non-test change is a docstring.

## Deviations from Plan

None. The plan was executed exactly as written.

## Issues Encountered

None.

## Threat Model Coverage

- T-01-25 (DoS through TradeRequest): mitigated by `le=MAX_QUANTITY`. The HTTP regression cases cover 1e24, 1e30, the integer 10**24 and the cap + 0.0001.
- T-01-26 (callers that skip TradeRequest): mitigated by the first-statement guard in `apply_trade`. The service tests show the account is unchanged and the Portfolio lock and transaction are released.
- T-01-27: accepted as planned. Phase 3 must validate each LLM trade with `TradeRequest.model_validate`.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- The 01-VERIFICATION.md gap (CR-01) is closed and Phase 1 can be re-verified.
- Phase 3's chat executor can call `Portfolio.trade` directly. An oversize LLM-proposed quantity becomes a per-trade `TradeRejected`, not an exception that aborts the rest of the reply.

## Self-Check: PASSED

- The 5 modified files exist. Commits 1376d52, eb8e1fb and 1a495a5 are ancestors of HEAD, which `git merge-base --is-ancestor` confirmed before the SUMMARY commit.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*
