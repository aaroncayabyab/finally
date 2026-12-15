---
phase: 02-trading-workstation-ui
plan: 14
subsystem: api
tags: [fastapi, decimal, valuation, nextjs, vitest, ui-spec, static-export]

requires:
  - phase: 02-trading-workstation-ui
    provides: "Plans 02-11, 02-12 and 02-13 (P&L gap rule, watchlist select button, keyed main-chart price), merged into this plan's base"
provides:
  - "_value_position values each position from its reported 4 dp quantity and avg_cost, so GET /api/portfolio is self-consistent and matches derivePortfolio to the cent (review WR-04 closed)"
  - "Backend service and HTTP tests plus a browser pin for the multi-lot example (-2.01 / -0.07)"
  - "02-UI-SPEC.md amended for the gap round: watchlist row semantics, P&L gap rule, keyed FlashPrice, new test hooks"
  - "Closing gates green over the combined gap round; static export rebuilt and checked for the round's markers"
affects: [phase-03-chat, e2e-tests, portfolio-context]

actuals:
  tokens: 3850
  tasks: 3
  commits: 3
plan_head_before: 695d9dce17a334aa320d294854f3f7714a67cd33
plan_head_after: 83313ab88dc69437bd03fbb85ace4ae38e8267af

tech-stack:
  added: []
  patterns:
    - "Value from what you report: a wire entry's derived money fields are computed from the same quantized fields it publishes"

key-files:
  created: []
  modified:
    - backend/app/services/valuation.py
    - backend/tests/services/test_valuation.py
    - backend/tests/api/test_portfolio_read.py
    - frontend/lib/portfolio/derive.ts
    - frontend/lib/portfolio/derive.test.ts
    - .planning/phases/02-trading-workstation-ui/02-UI-SPEC.md

key-decisions:
  - "WR-04 fixed by quantizing quantity and avg_cost once in _value_position and valuing from those; no cost_basis field (shape change) and no quantize-on-store (data rewrite), as the plan chose"
  - "Reported unrealized P&L may differ from cash actually paid minus market value by up to quantity x $0.00005; total value stays exact (cash + market value)"

patterns-established:
  - "Self-consistent body: market_value == round_half_up(quantity x current_price, 2) and unrealized_pnl == market_value - round_half_up(quantity x avg_cost, 2) on the reported 4 dp fields"

requirements-completed: [UI-08, PFUI-03, PFUI-02, MKT-01, MKT-03]

coverage:
  - id: D1
    description: "Multi-lot P&L uses the reported 4 dp average: service reports -2.01 / -0.01 for 300 @ 100.00666... priced at 100.00"
    requirement: "UI-08"
    verification:
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_pnl_uses_the_reported_four_place_average_cost"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every position in a valuation body is consistent with its own reported fields"
    requirement: "PFUI-03"
    verification:
      - kind: unit
        ref: "backend/tests/services/test_valuation.py#test_each_position_is_consistent_with_its_own_reported_fields"
        status: pass
    human_judgment: false
  - id: D3
    description: "GET /api/portfolio after 100 @ 10.00 + 200 @ 10.01 priced at 10.00 returns the exact body (-2.01, -0.07, 6998.0, 9998.0)"
    requirement: "UI-08"
    verification:
      - kind: integration
        ref: "backend/tests/api/test_portfolio_read.py#test_multi_lot_pnl_matches_the_reported_average_cost"
        status: pass
    human_judgment: false
  - id: D4
    description: "derivePortfolio computes the same -2.01 / -0.07 / 3000 / 9998 from that body; derive.ts comment states the real parity contract"
    requirement: "PFUI-03"
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/derive.test.ts#matches the server's cents for a multi-lot average (review WR-04)"
        status: pass
    human_judgment: false
  - id: D5
    description: "02-UI-SPEC.md amended for the watchlist row semantics, the P&L gap rule, the keyed main-chart FlashPrice and the new test hooks"
    requirement: "PFUI-02"
    verification:
      - kind: other
        ref: "grep -q watchlist-select-TICKER / data-breaks / data-isolated and ! grep 'more than 5 min apart' / 'whole row is a button-like target' on 02-UI-SPEC.md"
        status: pass
    human_judgment: false
  - id: D6
    description: "Static export rebuilt with the gap round's fixes (worktree copy); the main checkout's frontend/out must be rebuilt after merge"
    requirement: "MKT-01"
    verification:
      - kind: other
        ref: "NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && grep -rl watchlist-select- / data-breaks frontend/out/_next/static"
        status: pass
    human_judgment: true
    rationale: "The verified build lives in the worktree, which does not merge (frontend/out is gitignored). Someone must rebuild frontend/out in the main checkout after the merge and confirm / serves the fixes."

duration: 3min
completed: 2026-12-15
status: complete
---

# Phase 02 Plan 14: Multi-lot P&L parity, UI-SPEC amendments and closing gates Summary

**`_value_position` now values each position from the 4 dp quantity and avg_cost it reports. A 100 @ $10.00 + 200 @ $10.01 position priced at $10.00 shows -$2.01 on the server, over HTTP and in the browser. The UI-SPEC records the gap round's shipped behavior, and every gate is green over the combined round.**

## Performance

- **Duration:** about 3 min (measured from the ledger; plan reading came before that)
- **Started:** 2026-12-15T22:06:12Z
- **Completed:** 2026-12-15T22:09:14Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments

- Review WR-04 closed. Before this plan, the server computed P&L from the full-precision stored average (-$2.00) and the browser from the reported 4 dp average (-$2.01). Both now use the reported values. No response key or type changed. `trading.py` and the schema have an empty diff against d8e9c81.
- The multi-lot example is pinned at three levels: service, HTTP and browser. A self-consistency test covers three fractional and multi-lot positions.
- 02-UI-SPEC.md now matches what shipped in plans 02-11, 02-12 and 02-13. Four passages changed, 4 insertions and 4 deletions.
- Closing gates over the combined round:
  - Backend: 321 passed (318 baseline plus 3 new). `ruff check` and `ruff format --check` are clean.
  - Frontend: lint and typecheck exit 0. Vitest: 393 passed and 1 skipped, in 29 files plus 1 skipped. The baseline was 354.
  - Static export: rebuilt. `frontend/out/index.html` exists, and the built JavaScript contains `watchlist-select-` (1 file) and `data-breaks` (1 file).

## Task Commits

1. **Task 1: Tracer: multi-lot P&L parity.** RED `9c1da8f` (test), GREEN `28c66fa` (fix)
2. **Task 2: UI-SPEC amendments.** `83313ab` (docs)
3. **Task 3: Closing gates and export rebuild.** No commit: all gates passed and nothing needed fixing. `frontend/out` is gitignored.

## TDD Evidence (Task 1)

- **RED:** `cd backend && .venv/bin/python -m pytest -q tests/services/test_valuation.py tests/api/test_portfolio_read.py --junitxml=…` gave 3 failed and 16 passed, exit 1.
  - The classifier returned `RED_EVIDENCE_OK` (JUnit format, fresh report) for both targets: `tests.services.test_valuation#test_pnl_uses_the_reported_four_place_average_cost` and `tests.api.test_portfolio_read#test_multi_lot_pnl_matches_the_reported_average_cost`.
  - **Semantic assessment:** each target ran and failed on its planned assertion. `unrealized_pnl` was -2.0 where -2.01 was expected, in both the position and the portfolio total. The self-consistency test failed for the same reason. There were no import, collection or fixture faults.
- **Browser pin:** passed before and after, as the plan intended. It is the contract the backend now meets.
- **GREEN:** after `28c66fa`, 19 of 19 tests pass in the two backend files, and 73 of 73 in `lib/portfolio hooks`.
- **Tracer gate:** the run was interactive with `end-of-phase` mode and an automated-only verify. The verify was re-run and passed, so expansion continued.

## Files Created/Modified

- `backend/app/services/valuation.py`: quantizes `quantity` and `avg_cost` once with `Q4`, `ROUND_HALF_UP`, and uses them for both the wire entry and the market value, P&L and percent. The module docstring and the `_value_position` docstring were updated.
- `backend/tests/services/test_valuation.py`: two new tests, `test_pnl_uses_the_reported_four_place_average_cost` and `test_each_position_is_consistent_with_its_own_reported_fields`.
- `backend/tests/api/test_portfolio_read.py`: one new test, `test_multi_lot_pnl_matches_the_reported_average_cost`, which checks the exact body.
- `frontend/lib/portfolio/derive.ts`: only the module header comment changed. It now states the real parity contract ("from the reported 4 dp quantity and avg_cost").
- `frontend/lib/portfolio/derive.test.ts`: new test "matches the server's cents for a multi-lot average (review WR-04)".
- `.planning/phases/02-trading-workstation-ui/02-UI-SPEC.md`: four passages amended:
  - Watchlist "Rows, 52px" bullet.
  - P&L "Gaps:" bullet.
  - `FlashPrice` component row.
  - Test-hooks paragraph: `watchlist-select-TICKER` added, and `pnl-chart` now lists `data-points`, `data-breaks` and `data-isolated`.

## Decisions Made

- I followed the plan as specified. The names in the UI-SPEC match what plans 02-11, 02-12 and 02-13 shipped: `watchlist-select-TICKER`, `data-points`, `data-breaks`, `data-isolated` and `key={selected}`.
- The isolated dot is described as "6 px". `PnlChart` draws it as a `ReferenceDot` with `r={3}`, which is 6 px across.

## Deviations from Plan

None to the plan's code or docs. Two environment adjustments, neither touching tracked files:

1. **[Rule 3 - Blocking] Turbopack rejected the symlinked `frontend/node_modules`.** The symlink resolved outside the workspace root ("Could not find the Next.js package"). I replaced it with a copy-on-write APFS clone (`cp -cR`) of the main checkout's `node_modules`. It is gitignored and not committed.
2. **The build ran outside the sandbox.** `next build` binds a local port, and the sandbox refused it ("binding to a port … Operation not permitted"). As the plan expected and as plan 02-10 did, the build was re-run outside the sandbox and succeeded.

**Total deviations:** 1 environment fix (Rule 3). **Impact:** none on the delivered code.

## Issues Encountered

- `npx prettier --check` could not run, because prettier is not installed locally and the registry is blocked. The project's ESLint gate passed. I could not confirm formatting with prettier.

## Orchestrator Action Required

- **Rebuild `frontend/out` in the main checkout after merging.** The verified export is in this worktree's gitignored `frontend/out` and does not merge. Run `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build` outside the sandbox. Then confirm that `grep -rl "watchlist-select-" frontend/out/_next/static` and `grep -rl "data-breaks" frontend/out/_next/static` each find at least one file.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- The gap round (02-11 to 02-14) is complete and every gate is green. Phase 3's chat context reads the same valuation, so the AI will quote the same cents as the UI.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All six key files exist, and commits 9c1da8f, 28c66fa and 83313ab are ancestors of HEAD.
