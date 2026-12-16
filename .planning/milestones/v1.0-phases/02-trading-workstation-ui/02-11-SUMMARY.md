---
phase: 02-trading-workstation-ui
plan: 11
subsystem: ui
tags: [react, recharts, vitest, pnl-chart, gap-closure]

requires:
  - phase: 02-trading-workstation-ui
    provides: "buildPnlSeries and PnlChart (plan 02-08), accountStore history resource (plan 02-03)"
provides:
  - "Age- and step-aware P&L line-break rule: slotFor, breakThreshold, BREAK_FLOOR_MS, BREAK_FACTOR, HISTORY_POINTS, RAW_SNAPSHOT_MS, DAY_MS"
  - "isolatedPoints, and PnlChart dots for stored snapshots no segment reaches"
  - "pnl-chart data-breaks and data-isolated attributes for unit and E2E tests"
affects: [02-14, e2e-tests, pnl-chart]

actuals:
  tokens: 6333
  tasks: 3
  commits: 5
plan_head_before: 591f7af64d52bc7fb79b37aaf50329917ba10fde
plan_head_after: 68e57247b01086bd0da34a71429956825394fb3c

tech-stack:
  added: []
  patterns:
    - "Frontend constants mirror backend snapshot tiers (slotFor <-> TIERS/keep_ids, HISTORY_POINTS <-> HISTORY_LIMIT); each file names the other"
    - "Test-only backendHistory helper mirrors keep_ids + downsample_by_time to generate backend-shaped fixtures"

key-files:
  created: []
  modified:
    - frontend/lib/portfolio/pnlSeries.ts
    - frontend/lib/portfolio/pnlSeries.test.ts
    - frontend/features/pnl/PnlChart.tsx
    - frontend/features/pnl/PnlChart.test.tsx

key-decisions:
  - "A P&L line breaks only when a gap exceeds max(5 min, 3 x max(60 s, cleanup slot at the older point's age, span/499)); supersedes plan 02-08's fixed 5-minute rule"
  - "Ages are measured against the SSE live time, else the newest snapshot; the browser clock is never read"
  - "isolatedPoints returns (PnlPoint & { v: number })[], a subtype of the planned PnlPoint[], so the chart passes y without a null fallback"

patterns-established:
  - "Chart integrity attributes: data-points, data-breaks and data-isolated on the pnl-chart section"

requirements-completed: [PFUI-02]

coverage:
  - id: D1
    description: "Multi-day P&L history (3-day 500-point downsampled, 10-minute, hourly, daily tiers, backend-shaped 3- and 40-day histories) draws as an unbroken line"
    requirement: PFUI-02
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/pnlSeries.test.ts#long histories, thinned and downsampled histories"
        status: pass
      - kind: automated_ui
        ref: "frontend/features/pnl/PnlChart.test.tsx#draws a 3-day, 500-point history without breaks"
        status: pass
    human_judgment: false
  - id: D2
    description: "Tier boundaries and the 5-minute floor for fresh data are pinned; real outages (4 h, 3 h, 2 days, Monday/Wednesday, late live tail) still break exactly once each"
    requirement: PFUI-02
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/pnlSeries.test.ts#slotFor and breakThreshold, tier boundaries, outages, purity"
        status: pass
    human_judgment: false
  - id: D3
    description: "Stored snapshots isolated between breaks (or a lone snapshot with no live total) are drawn as 6 px dots, counted by data-isolated"
    requirement: PFUI-02
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/pnlSeries.test.ts#isolatedPoints"
        status: pass
      - kind: automated_ui
        ref: "frontend/features/pnl/PnlChart.test.tsx#draws a snapshot stranded before an outage as an isolated dot"
        status: pass
    human_judgment: false
  - id: D4
    description: "Isolated dots look right on a real multi-day chart (size, color, not confused with the live dot)"
    requirement: PFUI-02
    verification: []
    human_judgment: true
    rationale: "Recharts renders at 0x0 in jsdom, so dot geometry and appearance can only be judged in a browser"

duration: 6min
completed: 2026-12-15
status: complete
---

# Phase 02 Plan 11: P&L chart gap rule follows backend tiers and downsample step Summary

**The P&L line now breaks only across gaps over 3x the spacing the backend leaves at each age (cleanup slot or span/499, 5-minute floor), so multi-day history draws as a line, real outages still break, and stranded snapshots draw as dots.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-15T21:56:06Z
- **Completed:** 2026-12-15T22:02:57Z
- **Tasks:** 3
- **Files modified:** 4

## Accomplishments

- Closed 02-VERIFICATION.md gap / review CR-01: a 3-day, 500-point history renders in PnlChart with `data-breaks="0"` and `data-points="501"` (it produced 499 nulls, so it was effectively blank, before).
- New exports in `pnlSeries.ts`: `RAW_SNAPSHOT_MS`, `BREAK_FLOOR_MS`, `BREAK_FACTOR`, `HISTORY_POINTS`, `DAY_MS`, `slotFor`, `breakThreshold`, `isolatedPoints`. The fixed `GAP_MS` is gone (0 references).
- Tests pin each tier, the 30-minute and exactly-one-day boundaries, and backend-shaped histories. The shapes come from a test-only `backendHistory` that mirrors `keep_ids` + `downsample_by_time`. Real outages break exactly once each.
- `PnlChart` draws one 6 px `ReferenceDot` per isolated snapshot and exposes `data-breaks` and `data-isolated`. `connectNulls={false}` and `dot={false}` are kept.

## Task Commits

1. **Task 1 (tracer): 3-day, 500-point history draws unbroken.** RED `5c2bb73` (test), GREEN `1d00cdc` (fix)
2. **Task 2: pin tiers, boundaries, backend-shaped histories, outages, purity.** `1029034` (test)
3. **Task 3: isolated dots + data-isolated + full gate.** RED `5e2a799` (test), GREEN `68e5724` (fix)

## TDD Evidence

- **Task 1 RED:** target `lib/portfolio/pnlSeries.test.ts > long histories > draws a 3-day, 500-point history with a live tail as one unbroken line`. Classifier: `RED_EVIDENCE_OK` (TAP, `tap-flat`, target file only, NO_COLOR). Semantic assessment: the target ran and failed on its planned assertion, `expected length 501 but got 1000`, because the fixed 5-minute rule put a null between every pair. It was not a load or setup failure. The first capture included PnlChart.test.tsx, whose jest-dom multi-line messages made the TAP malformed, so the target file was recaptured alone.
- **Task 1 GREEN:** 22/22 passed. Tracer gate re-ran the `<verify>` command (22 passed) before expansion.
- **Task 2:** test-only (the plan expects most of its tests to pass on Task 1's code). It was proven by mutation, see below.
- **Task 3 RED:** target `PnlChart > draws a snapshot stranded before an outage as an isolated dot`. Classifier: `RED_EVIDENCE_OK` (JUnit XML from Vitest, fresh report). Semantic assessment: the target failed on `toHaveAttribute("data-isolated", "1")` because the attribute did not exist yet. That is the planned behavior. The `isolatedPoints` unit tests failed as `isolatedPoints is not a function` before GREEN. Those are expected missing-export failures and were not used as the RED target.
- **Task 3 GREEN:** 43/43 targeted; full suite 377 passed, 1 skipped.

## Mutation Checks (Task 2)

- **`BREAK_FACTOR = 1`:** 10 tests failed. They include the 3-day 500-point tests (pnlSeries and PnlChart), the breakThreshold values, both tier-boundary connected cases, both backendHistory histories and all three outage tests. **The plain "10-minute snapshots aged 1 to 7 days" test did not fail.** Its gaps equal the 600 000 ms slot exactly, so even a factor of 1 leaves them connected. The factor is still pinned by the breakThreshold test and by the backend-shaped 3-day history, which covers the same 10-minute tier and fails. Restored; `git diff` empty.
- **`step` dropped from `breakThreshold`:** 8 tests failed, including both 3-day 500-point tests, the breakThreshold step case, both backendHistory histories and the outage tests. Restored; `git diff` empty.

## Files Created/Modified

- `frontend/lib/portfolio/pnlSeries.ts`: the break rule (`slotFor`, `breakThreshold`, step and `now` computed in `buildPnlSeries`) and `isolatedPoints`. Header and doc comments describe the rule and name `backend/app/services/snapshots.py`.
- `frontend/lib/portfolio/pnlSeries.test.ts`: the two renamed BREAK_FLOOR_MS tests, plus blocks "long histories", "slotFor and breakThreshold", "tier boundaries", "thinned and downsampled histories", "outages", "purity" and "isolatedPoints". Helpers: `evenHistory`, `minutes`, `spaced`, `backendHistory`, `withHoles` and `pairBreaks`.
- `frontend/features/pnl/PnlChart.tsx`: `hasTail`, a memoized `isolated`, isolated `ReferenceDot`s, and the `data-breaks` and `data-isolated` attributes.
- `frontend/features/pnl/PnlChart.test.tsx`: tests for the 3-day 500-point history, the stranded snapshot and a lone snapshot with an unknown total, plus `data-breaks` "1" on the existing 10-minute-gap test.

## Decisions Made

- `isolatedPoints` returns `(PnlPoint & { v: number })[]`. This is assignable to the planned `PnlPoint[]` contract, and it lets `ReferenceDot` take `y={p.v}` without a fake `?? 0`.
- `hasTail` is computed once in PnlChart and reused for both `tailPoint` and `isolatedPoints`, so the two always agree on whether the last point is the live tail.

## Deviations from Plan

**1. [Rule 1 - Test fidelity] The 3-day RED test was first written with a local day constant**
- **Found during:** Task 1 RED
- **Issue:** Importing `DAY_MS` before it existed made the span `NaN`, and the test crashed with `RangeError: Invalid time value` (an invalid RED) instead of failing on its assertion.
- **Fix:** The RED commit used a local `86_400_000` constant. Task 2 switched the test to the exported `DAY_MS`.
- **Files modified:** `frontend/lib/portfolio/pnlSeries.test.ts`
- **Commit:** `5c2bb73`, then `1029034`

**2. Mutation result differs from the plan's expectation (recorded, not changed)**
- The plan expected `BREAK_FACTOR = 1` to fail "at least the 3-day and the 10-minute tests". The 3-day tests failed. The idealized 10-minute test did not, for the reason given under Mutation Checks. Its data was kept exactly as specified ("289 snapshots 10 minutes apart"), and the factor is still pinned by other tests.

**Total deviations:** 1 auto-fixed (Rule 1) and 1 recorded mutation-result difference. **Impact:** none on behavior. The plan's contracts and acceptance criteria all hold.

## Issues Encountered

- `npx prettier` is not installed in `frontend/node_modules` and tried to reach the registry, which the sandbox denied. No formatting was applied by it. Long lines were wrapped by hand, and ESLint and tsc pass.
- Plans 02-12 and 02-13 ran in parallel. The full gate here (lint, typecheck, 377 passed / 1 skipped) ran on this worktree's tree only, so no cross-plan failures were seen.

## Acceptance Criteria

- `grep -rw GAP_MS frontend/{lib,features,components,hooks} | wc -l` gives 0: PASS
- `export const BREAK_FLOOR_MS`, `export const BREAK_FACTOR`, `export function breakThreshold` and `export function isolatedPoints` are present: PASS
- `data-breaks`, `data-isolated`, `isolatedPoints(` and `connectNulls={false}` are in PnlChart.tsx: PASS
- `Date.now` appears 0 times in pnlSeries.ts: PASS
- `function backendHistory` is in pnlSeries.test.ts: PASS
- `npm --prefix frontend run lint`, `run typecheck` and `test` all exit 0, with 377 passed (baseline 354) and 1 skipped: PASS

## Next Phase Readiness

Ready for 02-14 (UI-SPEC amendment and static export rebuild). E2E tests can assert `data-breaks` and `data-isolated` on `pnl-chart`. If `backend/app/services/snapshots.py` changes `TIERS` or `HISTORY_LIMIT`, `slotFor` and `HISTORY_POINTS` must change with it.

## Self-Check: PASSED

- All four modified files exist. Commits 5c2bb73, 1d00cdc, 1029034, 5e2a799 and 68e5724 are ancestors of HEAD.
