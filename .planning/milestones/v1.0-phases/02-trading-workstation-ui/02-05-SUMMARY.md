---
phase: 02-trading-workstation-ui
plan: 05
subsystem: ui
tags: [nextjs, react, tailwind, container-queries, zustand, vitest, layout, throttle]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-01: Workstation tracer, connectPrices, loadAll, accountStore resources, mockApi/FakeEventSource harness"
  - phase: 02-trading-workstation-ui
    provides: "02-02: Panel, Skeleton, StatusDot, Toaster primitives and theme tokens"
  - phase: 02-trading-workstation-ui
    provides: "02-03: selectionStore (reconcileSelection, useSelected), usePortfolioResource, useHistoryResource"
provides:
  - "Workstation: fixed-height responsive shell (64 px header; 272/304 px watchlist | center | chat grid from lg; one scrolling column below lg)"
  - "Default ticker selection via reconcileSelection once the watchlist has data (MKT-04)"
  - "Panel frames at their final paths: Header, TradeBar, PositionsTable, MainChart, Heatmap, PnlChart, each with title, test id and loading skeleton"
  - "Toast mount outside the center column's scrolling body"
  - "lib/chartTiming.ts: MAIN_CHART_THROTTLE_MS, HEAT_COLOR_MS, TREEMAP_RELAYOUT_MS, PNL_TAIL_MS, HISTORY_REFRESH_MS"
  - "hooks/useThrottledValue.ts: leading-edge throttle that settles on the newest value"
affects: [02-06, 02-07, 02-08, 02-09, 02-10, phase-03-chat]

actuals:
  tokens: 5711        # chars/4 over the 11 files changed (22,845 chars)
  tasks: 3
  commits: 4
plan_head_before: f4e83d89115fb46b3b6d87b3119af0e3e9a6a6d8
plan_head_after: 1968af55d3b1b2e07edf91ccb34024987b04aa2c

tech-stack:
  added: []
  patterns:
    - "Grid without a column gap: the horizontal gutter is the center column's left padding, so the empty auto chat track adds no gutter"
    - "Container query (@container + @min-[640px]:grid-cols-2) for heatmap/P&L side by side, independent of the viewport"
    - "Selection side effects live in a null-rendering SelectionSync component, so resource refetches re-render nothing else in the shell"
    - "Frames own their final file path, export name, test id and title; later plans fill them in place without touching Workstation.tsx"
    - "Throttle state set only in the timer callback; a mirror ref lets the effect compare without depending on state"

key-files:
  created:
    - frontend/features/header/Header.tsx
    - frontend/features/trade/TradeBar.tsx
    - frontend/features/positions/PositionsTable.tsx
    - frontend/features/chart/MainChart.tsx
    - frontend/features/heatmap/Heatmap.tsx
    - frontend/features/pnl/PnlChart.tsx
    - frontend/lib/chartTiming.ts
    - frontend/hooks/useThrottledValue.ts
    - frontend/hooks/useThrottledValue.test.tsx
  modified:
    - frontend/features/Workstation.tsx
    - frontend/features/Workstation.test.tsx

key-decisions:
  - "The chat aside carries empty:hidden: below lg the one-column grid would otherwise add a stray 16 px row gap for the empty slot; Phase 3 content makes it visible again"
  - "The Toaster is wrapped in a positioned layer that is fixed to the viewport bottom below lg (the page scrolls there) and covers the center column from lg up, so toasts are always on screen"
  - "MainChart is a hand-built section with Panel styling, not Panel, because its frame must carry data-ticker and Panel accepts no extra attributes"
  - "useThrottledValue shows a change after a quiet spell on the next tick (0 ms timer) rather than synchronously, keeping the state setter inside the timer callback"
  - "Switching ms from 0 to positive at runtime resyncs the shown value on the next tick, so the hook never settles on a stale value"

patterns-established:
  - "Mount new panels only from features/<area>/<Panel>.tsx; Workstation.tsx owns layout only"
  - "Charts import cadences from lib/chartTiming.ts and throttle live inputs with useThrottledValue"

requirements-completed: [UI-01, UI-07, MKT-04]

coverage:
  - id: D1
    description: "Fixed-height shell with header, watchlist, center column and chat slot; the center column order is main chart, trade bar, heatmap, P&L, positions"
    requirement: UI-01
    verification:
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#renders the main chart, heatmap and P&L chart frames in the center column"
        status: pass
      - kind: other
        ref: "NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html"
        status: pass
    human_judgment: false
  - id: D2
    description: "Breakpoints at 1280/1024 px and the 640 px center-column container query switch exactly at their thresholds; no horizontal overflow on tablet"
    requirement: UI-01
    verification: []
    human_judgment: true
    rationale: "jsdom has no layout engine; breakpoints and container queries can only be checked in a real browser (plan Task 2 human-check, UI-01 edge backstop)"
  - id: D3
    description: "Header shows the live connection pill (connecting before open, Live after) and the stat labels with skeletons"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#shows the connection pill as connecting until the stream opens, then connected"
        status: pass
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#renders the header stats, the trade bar and the positions frame"
        status: pass
    human_judgment: false
  - id: D4
    description: "Default selection is the first watchlist ticker in server order once the watchlist loads, and the main chart frame follows it via data-ticker"
    requirement: MKT-04
    verification:
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#selects the first watchlist ticker in server order once the watchlist loads"
        status: pass
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#renders the main chart, heatmap and P&L chart frames in the center column"
        status: pass
    human_judgment: false
  - id: D5
    description: "Phase 3 chat slot is an empty aside with data-slot chat and data-testid chat-slot"
    verification:
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#keeps the Phase 3 chat slot empty"
        status: pass
    human_judgment: false
  - id: D6
    description: "useThrottledValue: first value at once, newest value at each deadline, interval 0 passes through, no timer left after unmount"
    verification:
      - kind: unit
        ref: "frontend/hooks/useThrottledValue.test.tsx (6 tests)"
        status: pass
    human_judgment: false
  - id: D7
    description: "Chart cadence constants exported from lib/chartTiming.ts"
    verification:
      - kind: other
        ref: "grep -c 'export const TREEMAP_RELAYOUT_MS|HISTORY_REFRESH_MS' frontend/lib/chartTiming.ts; npm --prefix frontend run typecheck"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 05: Workstation Layout and Chart Plumbing Summary

**Fixed-height responsive workstation shell (64 px header, 272/304 px watchlist, internally scrolling center column with a 640 px container query, collapsed Phase 3 chat slot) with six skeleton panel frames, default first-watchlist selection, and the shared chart cadences plus a leading-edge `useThrottledValue` hook.**

## Performance

- **Duration:** about 8 min
- **Started:** 2026-12-15T19:56:51Z
- **Completed:** 2026-12-15T20:03:32Z
- **Tasks:** 3
- **Files modified:** 11 (9 created, 2 modified)

## Accomplishments

- `Workstation.tsx` lays out the final page: an `h-dvh` flex shell from `lg`, a grid of `272px` (`lg`) or `304px` (`xl`) watchlist, `minmax(0,1fr)` center and an `auto` chat track, with no column gap (the gutter is the center column's 16 px left padding). Below `lg` it is one scrolling column with the watchlist capped at 320 px.
- The center column scrolls internally from `lg` up and holds, in order, `MainChart`, `TradeBar`, a container-query grid (heatmap left, P&L right at 640 px and wider) and `PositionsTable`. The toast stack sits outside the scrolling body.
- Default selection: a `SelectionSync` component calls `reconcileSelection(watchlistTickers, positionTickers)` only once the watchlist has data, and again whenever either list changes.
- Six frames at their final paths, each with its UI-SPEC title, test id and loading skeleton: `Header` (wordmark with the accent dot, 120x28 and 80x20 stat skeletons, live `StatusDot`), `TradeBar` (title only, no skeletons), `PositionsTable` (3 rows of 36 px), `MainChart` (344 px, `data-ticker`), `Heatmap` ("Holdings map", 288 px) and `PnlChart` ("Portfolio value", 288 px).
- `lib/chartTiming.ts` holds the five chart cadences, and `hooks/useThrottledValue.ts` throttles live values with a single pending timer.

## Task Commits

1. **Task 1: Fixed-height responsive shell with header, trade bar and positions frames, default selection and toast mount** - `a63a699` (feat)
2. **Task 2: Main chart, heatmap and P&L chart frames mounted in the center column, then the production build** - `d9cb387` (feat)
3. **Task 3: Shared chart plumbing (TDD)**
   - RED: `e6c5268` (test)
   - GREEN: `1968af5` (feat)

## TDD Gate Compliance

Task 3 has a `test(02-05)` RED commit (`e6c5268`) followed by a `feat(02-05)` GREEN commit (`1968af5`). No refactor commit was needed.

- **RED:** the test was committed with a contract-typed skeleton that freezes the first value, so every failure is an assertion, not an import error. Evidence was captured per target with Vitest's `tap-flat` reporter and `-t`, and `check tdd-red-evidence` classified all three `RED_EVIDENCE_OK` (`target_test_failed`). The records are in the gitignored `.gsd/tdd-evidence/02-05/`.
  - `surfaces the newest of the changes at 0, 300 and 600 ms at 1000 ms`: "expected 'first' to be 't600'". The skeleton never surfaces a later value. This is the planned behavior failing.
  - `passes every value through with an interval of 0`: "expected 1 to be 2". The skeleton ignores `ms`.
  - `clears its pending timer on unmount`: "expected +0 to be 1". With no pending update there is nothing to clear, so the test's precondition (one pending timer) fails as an assertion.
  - Semantic assessment: all three targets ran and failed on their planned assertions. There were no load, collection or fixture faults.
  - `shows the first value at once` passed in RED, as expected: the skeleton already returns the first value. It guards the leading edge.
- **GREEN:** `useThrottledValue` keeps the shown value in state and a mirror ref. An effect keyed on `[value, ms]` schedules one `setTimeout` for the time left until `shownAt + ms` (0 when due), and its cleanup clears that timer. All 6 tests pass, and so does the full suite (202 tests).

## Files Created/Modified

- `frontend/features/Workstation.tsx`: shell grid, responsive layout, `SelectionSync`, toast mount, every panel mounted
- `frontend/features/Workstation.test.tsx`: tracer kept, plus connection pill, header and frames, default selection, chart frames and order, empty chat slot (6 tests)
- `frontend/features/header/Header.tsx`: 64 px header, wordmark with accent dot, stat skeletons, `StatusDot status={useConnStatus()}`
- `frontend/features/trade/TradeBar.tsx`: 64 px Panel-styled bar with the "Trade" title
- `frontend/features/positions/PositionsTable.tsx`: "Positions" Panel (`positions-table`), 216 px minimum height, 3 skeleton rows while loading
- `frontend/features/chart/MainChart.tsx`: 344 px frame (`main-chart`, `data-ticker`), header-row skeletons and a plot skeleton
- `frontend/features/heatmap/Heatmap.tsx`: "Holdings map" Panel (`heatmap`) with a full-plot skeleton
- `frontend/features/pnl/PnlChart.tsx`: "Portfolio value" Panel (`pnl-chart`) with a plot skeleton
- `frontend/lib/chartTiming.ts`: the five cadence constants
- `frontend/hooks/useThrottledValue.ts` and its test

## Decisions Made

See `key-decisions` in the frontmatter. The main ones are the `empty:hidden` chat aside, the toast layer that switches between fixed and absolute positioning, and building `MainChart` as its own section so it can carry `data-ticker`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Stray row gap from the empty chat slot below lg**
- **Found during:** Task 1
- **Issue:** Below `lg` the grid is one column, so the empty chat aside takes its own row and the 16 px row gap adds blank space at the bottom of the page.
- **Fix:** `empty:hidden` on the aside. It stays empty, keeps `data-slot` and `data-testid`, and becomes visible as soon as Phase 3 renders content into it.
- **Files modified:** `frontend/features/Workstation.tsx`
- **Verification:** the chat-slot test passes; the built CSS contains `empty:hidden`.
- **Committed in:** `a63a699`

**2. [Rule 2 - Missing critical] Toasts off screen on the scrolling tablet layout**
- **Found during:** Task 1
- **Issue:** `Toaster` positions itself at the bottom of its nearest positioned ancestor. Below `lg` the center column is as tall as its content and the page scrolls, so toasts would land at the bottom of the page, out of view.
- **Fix:** the `Toaster` sits in a pointer-events-none layer: `fixed inset-x-0 bottom-0` below `lg` (the viewport bottom), and `lg:absolute lg:inset-0` from `lg` up (the center column, outside its scrolling body, as planned). `components/Toaster.tsx` is unchanged.
- **Files modified:** `frontend/features/Workstation.tsx`
- **Verification:** the build passes. Visual placement is part of the human layout check.
- **Committed in:** `a63a699`

**3. [Rule 1 - Test] Header query scoped to the banner**
- **Found during:** Task 2
- **Issue:** after the P&L frame was mounted, "Portfolio value" appears twice: as a header stat label and as the P&L panel title. `getByText` was ambiguous.
- **Fix:** the header assertions query `within(getByRole("banner"))`.
- **Files modified:** `frontend/features/Workstation.test.tsx`
- **Committed in:** `d9cb387`

---

**Total deviations:** 3 auto-fixed (1 layout bug, 1 missing critical, 1 test fix)
**Impact on plan:** small layout corrections inside `Workstation.tsx`. No new files, no scope creep. `WatchlistPanel` was mounted as it is and not edited.

## Issues Encountered

- `next build` binds a local port, which the sandbox blocks, so it ran with the sandbox disabled. It succeeded and produced `frontend/out/index.html`. The built CSS contains the `304px`/`272px` grid templates, `@container (min-width:640px)`, `h-dvh`, `max-h-[320px]`, `*:shrink-0` and `empty:hidden`.

## Known Stubs

These are intentional frames. Each later plan fills its frame in place:

| File | Stub | Resolved by |
|------|------|-------------|
| `frontend/features/header/Header.tsx` | Stat values are permanent skeletons; no Reset button yet | 02-07 (stats), 02-10 (Reset) |
| `frontend/features/trade/TradeBar.tsx` | Title only, no form | 02-07 |
| `frontend/features/positions/PositionsTable.tsx` | Empty body once loaded; no table, count, empty or error state | 02-07 |
| `frontend/features/chart/MainChart.tsx` | Permanent skeletons; no plot, warming-up states or `data-state` | 02-08 |
| `frontend/features/pnl/PnlChart.tsx` | Empty body once loaded; no chart | 02-08 |
| `frontend/features/heatmap/Heatmap.tsx` | Empty body once loaded; no treemap | 02-09 |

## User Setup Required

None. No external service configuration required.

## Next Phase Readiness

- Plans 02-07, 02-08 and 02-09 can fill their frames in parallel without touching `Workstation.tsx`. Each frame keeps its export name, test id and title.
- Plan 02-06 rewrites `features/watchlist/*`. The watchlist cell is a `grid-rows-[minmax(0,1fr)]` wrapper, so a `Panel` root fills the full column height from `lg` up and is capped at 320 px below it. The Workstation test relies only on `watchlist-row-*`, `price-*` and `chat-slot`.
- Human check pending (end of phase): at 1280/1279, 1024/1023 and 768 px wide, confirm the column widths, the single-column order, that nothing overflows horizontally, and that heatmap and P&L sit side by side only when the center column is at least 640 px wide.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 9 created files exist; task commits a63a699, d9cb387, e6c5268, 1968af5 are ancestors of HEAD; every task acceptance grep returns >= 1; plan verification (full Vitest 202/202, scoped ESLint, tsc, static export build) passed.
