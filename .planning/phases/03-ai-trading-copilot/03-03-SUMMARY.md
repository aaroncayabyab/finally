---
phase: 03-ai-trading-copilot
plan: 03
subsystem: ui
tags: [react, zustand, tailwind, css-animation, svg, vitest]

requires:
  - phase: 02-trading-workstation-ui
    provides: "highlight-accent utility, toastStore timer pattern, WatchlistRow/PositionsTable/Heatmap surfaces"
provides:
  - "lib/ui/highlightStore.ts: HIGHLIGHT_MS, HighlightSource, HighlightEntry, highlightStore, highlightTickers, endHighlight, useHighlight, _resetHighlightsForTests"
  - "hooks/useGlow.ts: useGlow({ref, ticker, className, sources, targets}) for restart, mid-glow delay and animationend"
  - "globals.css: highlight-accent-fill, highlight-accent-svg, drawer-enter utilities and keyframes, highlight-fill-static / highlight-svg-static, reduced-motion variants"
  - "data-highlight=\"ai|user\" on watchlist-row-T; data-highlight=\"ai\" on position-row-T and heatmap-tile-T"
affects: [03-07 chat drawer (drawer-enter), 03-08 chat store (highlightTickers after reply), 04 Playwright (data-highlight hooks)]

actuals:
  tokens: 14110
  tasks: 2
  commits: 4

tech-stack:
  added: []
  patterns:
    - "Per-ticker transient UI state in a vanilla Zustand store with module timers, read through a narrow per-ticker selector"
    - "useGlow: imperative remove-reflow-add restart keyed on seq, negative animation-delay for mid-glow mounts, plus the class in JSX so a className rewrite keeps the glow"
    - "SVG glow via an overlay rect whose base stroke/fill opacity is 0"

key-files:
  created:
    - frontend/lib/ui/highlightStore.ts
    - frontend/lib/ui/highlightStore.test.ts
    - frontend/hooks/useGlow.ts
    - frontend/hooks/useGlow.test.tsx
  modified:
    - frontend/app/globals.css
    - frontend/features/watchlist/WatchlistPanel.tsx
    - frontend/features/watchlist/WatchlistRow.tsx
    - frontend/features/watchlist/AddTickerForm.tsx
    - frontend/features/watchlist/WatchlistPanel.test.tsx
    - frontend/features/positions/PositionsTable.tsx
    - frontend/features/positions/PositionsTable.test.tsx
    - frontend/features/heatmap/Heatmap.tsx
    - frontend/features/heatmap/Heatmap.test.tsx

key-decisions:
  - "Surfaces also put the glow class in their JSX className while active, so a re-render that rewrites className (selection change on the watchlist row, P&L recolor on position cells) never drops the glow mid-animation; useGlow still does the remove-reflow-add restart and the animation-delay"
  - "useGlow's targets option must be a stable module-level function (PositionsTable uses rowCells); an inline function would restart the glow on every render"
  - "A repeat request replaces the entry, so the latest source wins: a manual duplicate-add of a ticker that is AI-glowing switches it to user (the watchlist row keeps glowing; position/heatmap glows end)"

patterns-established:
  - "Glow surfaces: call useGlow with the surface's sources, render data-highlight={active?.source}, include the class in JSX while active"

requirements-completed: [CHATUI-05]

coverage:
  - id: D1
    description: "Per-ticker highlight store: unique tickers in one update, 1,500 ms expiry, higher seq and fresh duration on repeat, stale end ignored, timers cleared"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/lib/ui/highlightStore.test.ts"
        status: pass
    human_judgment: false
  - id: D2
    description: "useGlow: accepted sources only, restart on seq change, -elapsed animation-delay on mid-glow mount, end on own or target animationend"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/hooks/useGlow.test.tsx"
        status: pass
    human_judgment: false
  - id: D3
    description: "Watchlist row glows from the shared store for user (manual add, duplicate) and ai, with data-highlight"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#AI highlight"
        status: pass
    human_judgment: false
  - id: D4
    description: "Position row tints every cell for ai only, keeps the tint through a recolor, shows the remainder on mid-glow mount; empty body mentions FinAlly"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/features/positions/PositionsTable.test.tsx#AI highlight"
        status: pass
    human_judgment: false
  - id: D5
    description: "Heatmap tile draws an inset accent overlay rect for ai only, between fill and labels, coexisting with the selected outline"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/features/heatmap/Heatmap.test.tsx#AI highlight"
        status: pass
    human_judgment: false
  - id: D6
    description: "In a real browser the three glows (row box-shadow, cell tint, SVG overlay stroke and fill) visibly fade over about 1.5 s, a refetch-mounted row shows the remainder, and reduced motion shows the static variant"
    requirement: CHATUI-05
    verification: []
    human_judgment: true
    rationale: "Backstop B1: jsdom does not run CSS animations or paint SVG; the visual fade and reduced-motion variant need a real browser (end-of-phase check, after plan 03-08 wires highlightTickers to chat replies)"

duration: 6min
completed: 2026-12-15
status: complete
plan_head_before: 04c642b01145dc8f456bc49c2f5d6fc4bd8d7eb6
plan_head_after: a67ad872ff085c4256aac522271683394c1b557f
---

# Phase 3 Plan 03: "AI did this" Glow Summary

**A per-ticker Zustand highlight store and a shared `useGlow` hook. They drive a 1.5 s accent glow on watchlist rows (box-shadow), position-row cells (new `highlight-accent-fill` tint) and heatmap tiles (new `highlight-accent-svg` overlay rect), with restart, mid-glow catch-up and reduced-motion variants. The watchlist's manual-add glow now runs on the same store.**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-16T00:59:16Z
- **Completed:** 2026-12-16T01:05:30Z
- **Tasks:** 2
- **Files modified:** 13

## Accomplishments
- `highlightStore` keeps `{seq, until, source}` per ticker. Each ticker has one module timer, which is cleared when the entry is replaced, ended or reset (T-03-15). `useHighlight` is a narrow per-ticker selector.
- `useGlow` restarts the animation on a new `seq` and sets `animation-delay: -<elapsed>ms` for an element that mounts mid-glow. It ends the glow on the surface's own `animationend` through `endHighlight`, which ignores a stale seq.
- `globals.css` gains the `highlight-accent-fill`, `highlight-accent-svg` and `drawer-enter` utilities and keyframes, plus static reduced-motion variants (`steps(1, end)`). `drawer-enter` is added to the `animation: none` list. No new tokens.
- The watchlist's panel-local highlight state and its props (`highlighted`, `highlightSeq`, `onHighlightEnd`, `onHighlight`) are removed. `AddTickerForm` calls `highlightTickers([ticker], "user")`.
- Position rows tint every `<td>` for source "ai". Heatmap tiles draw an inset overlay rect (rx 3, 2 px accent stroke, accent fill, pointer-events none) after the selected outline and before the labels.
- The positions empty body now reads "Buy shares from the trade bar to open your first position. Or ask FinAlly."

## Task Commits

1. **Task 1: Highlight store, useGlow, CSS utilities, watchlist migration**
   - `3aeefe9` (test, RED)
   - `02466c0` (feat, GREEN)
2. **Task 2: Position-row tint, heatmap overlay, positions empty copy**
   - `1953df3` (test, RED)
   - `a67ad87` (feat, GREEN)

## Files Created/Modified
- `frontend/lib/ui/highlightStore.ts`: the per-ticker glow store and its actions
- `frontend/hooks/useGlow.ts`: restart, mid-glow delay and end handling, shared by the three surfaces
- `frontend/app/globals.css`: three new utilities, their keyframes and the reduced-motion variants
- `frontend/features/watchlist/{WatchlistPanel,WatchlistRow,AddTickerForm}.tsx`: moved onto the store; the row renders `data-highlight`
- `frontend/features/positions/PositionsTable.tsx`: cell tint on `PositionRow`, new empty copy
- `frontend/features/heatmap/Heatmap.tsx`: overlay rect on `HeatTile`, with hooks placed before the `depth === 0` return
- Tests: `highlightStore.test.ts` and `useGlow.test.tsx` (new); watchlist, positions and heatmap suites extended

## Decisions Made
- While a glow is active, each surface also puts the glow class in its JSX `className`, not only on the DOM through `useGlow`. Without this, a re-render that rewrites `className` drops the class mid-glow: the selected style on the watchlist row and the up/down recolor of P&L cells both rewrite it. A test covers the recolor case.
- `useGlow`'s `targets` must be a stable function: `PositionsTable` uses a module-level `rowCells`. The hook's doc comment says so.
- The latest source wins on a repeat request for the same ticker.

## Deviations from Plan

None. The plan was executed as written. The JSX-className reinforcement above adds to the plan's imperative approach and does not replace it.

## Issues Encountered
- `next build` (Turbopack PostCSS worker) needs to bind a local port, which the sandbox blocks. The build was re-run outside the sandbox and passed. `frontend/out/index.html` exists, and the compiled CSS contains the new utilities, keyframes and reduced-motion rules. The `.drawer-enter` utility class itself is emitted only once a component uses it (plan 03-07). Its keyframes and reduced-motion rule are emitted already.

## Verification
- `npm --prefix frontend test`: 31 files passed and 1 skipped; 426 tests passed and 1 skipped
- `npm --prefix frontend run lint` and `typecheck`: clean
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html`: passes
- Acceptance greps: every count meets its target (`@utility highlight-accent-fill/svg/drawer-enter` = 1 each, `useState<Highlight` = 0, `data-highlight` = 1 in each of WatchlistRow, PositionsTable and Heatmap, and `Or ask FinAlly.` = 1)

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- Plan 03-08 can call `highlightTickers(executedTickers, "ai")` after the post-reply `loadAll()`.
- Plan 03-07 can use the `drawer-enter` class.
- Backstop B1, the real-browser visual check, is still open for the end of the phase.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 4 task commits are ancestors of HEAD, and every created file exists on disk.
