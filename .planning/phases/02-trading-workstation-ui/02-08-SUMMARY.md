---
phase: 02-trading-workstation-ui
plan: 08
subsystem: ui
tags: [react, recharts, zustand, vitest, charts, time-series]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-05: MainChart and PnlChart frames, lib/chartTiming.ts cadences, hooks/useThrottledValue.ts"
  - phase: 02-trading-workstation-ui
    provides: "02-06: FlashPrice/ChangeChip in use, shared useSeries buffers feeding sparklines"
  - phase: 02-trading-workstation-ui
    provides: "02-01..02-04: marketStore (firstTickAt, lastTickAt), accountStore resources and refreshHistory, useLivePortfolio, format helpers, selectionStore"
provides:
  - "MainChart: selected-ticker price chart on a numeric epoch-ms axis with loading, nothing-selected, awaiting-price, collecting and ready states (data-state, data-reason)"
  - "PnlChart: portfolio value chart with gap breaks, a 1 Hz live tail, change line, data-points/data-trend and a 60 s history refresh"
  - "lib/portfolio/pnlSeries.ts: GAP_MS, PnlPoint, buildPnlSeries"
  - "Shared chart anatomy exported from features/chart/MainChart.tsx: CHART_INK, AXIS_TICK, AXIS_LINE, CROSSHAIR, PLOT_MARGIN, paddedDomain, svgId, ChartTooltipCard, hoveredPoint"
affects: [02-09, 02-10, phase-03-chat]

actuals:
  tokens: 10150        # chars/4 over the 6 files changed (40,601 chars)
  tasks: 2
  commits: 5
plan_head_before: aadfc0370bd112bbb84f72d07226b7921ef4203e
plan_head_after: a6d02686cb56990634c9903315b930daf38e4750

tech-stack:
  added: []
  patterns:
    - "Recharts 3 charts use the responsive prop with a CSS 100% size, isAnimationActive={false}, numeric X with domain dataMin..dataMax"
    - "Throttle a {ticker, series} memo, and draw the raw series when the throttled value still belongs to the previous ticker, so a selection change never shows stale data"
    - "SVG paint uses theme tokens as var(--color-*) strings from one CHART_INK map"
    - "Chart state is exposed as data-* attributes on the panel element, since jsdom renders charts at 0x0"

key-files:
  created:
    - frontend/features/chart/MainChart.test.tsx
    - frontend/lib/portfolio/pnlSeries.ts
    - frontend/lib/portfolio/pnlSeries.test.ts
    - frontend/features/pnl/PnlChart.test.tsx
  modified:
    - frontend/features/chart/MainChart.tsx
    - frontend/features/pnl/PnlChart.tsx

key-decisions:
  - "Shared axis, grid, tooltip and domain helpers are exported from MainChart.tsx, not a new module, to stay inside the plan's files; PnlChart imports them"
  - "MainChart shows a plot skeleton (data-reason loading) while the watchlist has not loaded, so 'Nothing selected' never flashes before the default selection"
  - "PnlChart is a hand-built section like MainChart, because Panel cannot carry data-points and data-trend"
  - "A live tail more than GAP_MS after the last snapshot (after a restart) is also separated by a null, so the line never bridges time the app was off"
  - "The P&L live dot is a ReferenceDot with an SVG halo using motion-safe:animate-pulse, since animate-pulse-soft is a box-shadow animation that does not apply to SVG"

patterns-established:
  - "Chart tooltips: module-level content functions calling ChartTooltipCard with hoveredPoint(props)"
  - "Gap rule for time series: a null midpoint between points strictly more than GAP_MS apart, rendered with connectNulls={false}"

requirements-completed: [MKT-04, PFUI-02]

coverage:
  - id: D1
    description: "Main chart follows the selection on a true time axis and shows the right state for loading, nothing selected, no price yet, too few points and ready"
    requirement: "MKT-04"
    verification:
      - kind: unit
        ref: "frontend/features/chart/MainChart.test.tsx (10 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Main chart header with ticker, flashing price, signed change and caption; plot redraw throttled to MAIN_CHART_THROTTLE_MS"
    requirement: "MKT-04"
    verification:
      - kind: unit
        ref: "frontend/features/chart/MainChart.test.tsx#shows the ticker, live price, signed change against the reference and the caption"
        status: pass
      - kind: unit
        ref: "frontend/features/chart/MainChart.test.tsx#redraws the plot at most once per MAIN_CHART_THROTTLE_MS"
        status: pass
    human_judgment: false
  - id: D3
    description: "buildPnlSeries: ordering, GAP_MS adjacency, live tail replacement and clamping, empty and null cases"
    requirement: "PFUI-02"
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/pnlSeries.test.ts (10 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "P&L chart states, change line, data-points, trend color and 60 s refresh with cleanup"
    requirement: "PFUI-02"
    verification:
      - kind: unit
        ref: "frontend/features/pnl/PnlChart.test.tsx (10 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Visual quality of both charts in a real browser: line, gradient, axes, tooltip card, crosshair and pulsing live dot"
    verification: []
    human_judgment: true
    rationale: "jsdom renders Recharts at 0x0, so geometry and appearance can only be judged in a browser"

duration: 8min
completed: 2026-12-15
status: complete
---

# Phase 02 Plan 08: Main Chart and P&L Chart Summary

**Recharts 3 main chart for the selected ticker and a portfolio value chart with gap breaks and a 1 Hz live tail, both on true epoch-ms time axes with animation off**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-15T20:12:09Z
- **Completed:** 2026-12-15T20:20:17Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- `MainChart` draws the selected ticker's prices since page load as a 2 px primary line with a 28%-to-0 gradient, a right-side Y axis padded by 8% (at least $0.05), a horizontal-only grid, a dashed crosshair and a tooltip card. Redraws are throttled to `MAIN_CHART_THROTTLE_MS`.
- Main chart states carry `data-state` (warming or ready) and `data-reason` (loading, nothing-selected, awaiting-price, collecting, ready), with the UI-SPEC copy and a 300 ms plot skeleton before "Collecting live prices…".
- `buildPnlSeries` sorts snapshots by time (stable), inserts a null midpoint between points more than 5 min apart, appends the live total as the last point, and draws a flat line from the first tick when nothing is stored.
- `PnlChart` plots that series with `connectNulls={false}`, colors it up or down against the first point, shows the change as signed $ and % with glyphs (or "—"), marks the live point with a pulsing dot, shows "History builds every minute." with 1 or fewer snapshots, and refetches history every 60 s from an effect that is cleared on unmount.

## Task Commits

1. **Task 1: Main chart** - `3f6120c` (test, RED), `6015bf8` (feat, GREEN)
2. **Task 2: P&L series and chart** - `05e787c` (test, RED), `68972c2` (feat, GREEN)
3. **Refactor:** `a6d0268` (refactor: wrap main chart lines to 100 columns, no behavior change)

## TDD Gate Compliance

- **Task 1 RED:** 10 tests failed on assertions (for example `data-state` was null, because the frame had no plot states yet). `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` for target `MainChart > is ready with 2 points and labels the plot with the ticker and last price`, using a Vitest JUnit report. Vitest's TAP reporter wrote multi-line YAML messages that the classifier rejected as malformed, so the evidence was recaptured with the JUnit reporter. Semantic assessment: the target ran and failed on its first planned assertion. There were no import, syntax or fixture faults.
- **Task 2 RED:** 18 of 20 tests failed on assertions. The target was `buildPnlSeries > puts one null point between snapshots more than GAP_MS apart`, and it got `[]` from a contract stub. The verdict was `RED_EVIDENCE_OK` (JUnit). The stub of `pnlSeries.ts` (signature only, `GAP_MS = 0`, returns `[]`) was committed with the RED tests so the suite loads and fails on assertions, not on a missing module. Two PnlChart tests passed in RED because they describe frame behavior that already existed: the loading skeleton, and a caption that should be absent with 3 snapshots.
- **GREEN:** all 30 plan tests pass, and so does the full suite (284 tests).

## Files Created/Modified

- `frontend/features/chart/MainChart.tsx` - The main chart, plus the shared chart anatomy (ink tokens, axis styles, `paddedDomain`, `svgId`, `ChartTooltipCard`, `hoveredPoint`)
- `frontend/features/chart/MainChart.test.tsx` - Tests for states, header, selection switch and throttle
- `frontend/lib/portfolio/pnlSeries.ts` - `GAP_MS`, `PnlPoint`, `buildPnlSeries`
- `frontend/lib/portfolio/pnlSeries.test.ts` - Tests for ordering, gaps, the tail and edge cases
- `frontend/features/pnl/PnlChart.tsx` - The P&L chart with the live tail, change line and 60 s refresh
- `frontend/features/pnl/PnlChart.test.tsx` - Tests for states, change line, counts, trend and refresh lifecycle

## Decisions Made

- The shared chart helpers live in `MainChart.tsx` and are exported from there, which keeps this plan inside its own files. A later plan may move them to their own module.
- While the watchlist has not loaded and nothing is selected, the main chart shows a skeleton (`data-reason="loading"`). This keeps "Nothing selected" from flashing on page load before `SelectionSync` picks the default ticker.
- The P&L chart is a hand-built `section` with the same header markup as `Panel` (`aria-labelledby` its h2). It follows the precedent 02-05 set for `MainChart`, because `Panel` does not pass `data-*` attributes through.
- The null-gap rule also applies between the last snapshot and the live tail. After a restart, the tail is not joined to a snapshot from hours ago.
- Both charts paint SVG with `var(--color-*)` theme tokens. Every token used is already emitted, because it backs utility classes elsewhere.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The pulsing live dot uses `motion-safe:animate-pulse` instead of `animate-pulse-soft`**
- **Found during:** Task 2
- **Issue:** `animate-pulse-soft` animates `box-shadow`, which SVG elements do not render, so the P&L live dot would never pulse.
- **Fix:** A halo circle behind the 8 px dot uses Tailwind's opacity `animate-pulse` under `motion-safe`, so it stays still under reduced motion.
- **Files modified:** frontend/features/pnl/PnlChart.tsx
- **Committed in:** 68972c2

**2. [Rule 2 - Missing critical] Loading state for the main chart before the watchlist loads**
- **Found during:** Task 1
- **Issue:** As planned, a null selection always rendered "Nothing selected", including during the normal page-load window before the default selection.
- **Fix:** Added `data-reason="loading"` with a plot skeleton until the watchlist resource has data. A test covers it.
- **Files modified:** frontend/features/chart/MainChart.tsx, frontend/features/chart/MainChart.test.tsx
- **Committed in:** 3f6120c, 6015bf8

**3. [Interpretation] Change chip text**
- The plan's behavior bullet lists "+$2.50" and "▲ +1.32%". The specified `ChangeChip showDollar` renders one string, "▲ +$2.50 +1.32%". The test asserts the dollar part, the percent part, the leading glyph and `data-sign="up"`. The chip component was not changed.

---

**Total deviations:** 2 auto-fixed (1 bug, 1 missing critical) and 1 interpretation
**Impact on plan:** Small correctness and UX fixes, with no scope creep. No file outside `files_modified` was touched.

## Issues Encountered

- Vitest's TAP reporters (`tap`, `tap-flat`) write multi-line failure messages that break TAP YAML. RED evidence was captured with `--reporter=junit` instead, which the classifier accepted.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Plan 02-10's profiler spike can tune `MAIN_CHART_THROTTLE_MS` and `PNL_TAIL_MS` in `lib/chartTiming.ts` without changing these components.
- E2E can assert `main-chart` `data-state` and `data-ticker`, and `pnl-chart` `data-points`.
- The visual check of both charts in a browser is left for phase verification (coverage D5).

## Self-Check: PASSED

- All 6 key files exist on disk. All 5 task commits (3f6120c, 6015bf8, 05e787c, 68972c2, a6d0268) are ancestors of HEAD.
- Acceptance greps: MainChart `isAnimationActive={false}` 2, `dataMin` 1, `Collecting live prices…` 1, `ResponsiveContainer` 0. PnlChart `connectNulls={false}` 1, `History builds every minute.` 1, `HISTORY_REFRESH_MS` 2. pnlSeries `export const GAP_MS` 1.
- Plan verification: `npm --prefix frontend test` gives 21 files and 284 tests passed. `npm --prefix frontend run lint -- features/chart features/pnl lib hooks` and `npm --prefix frontend run typecheck` both exit 0.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*
