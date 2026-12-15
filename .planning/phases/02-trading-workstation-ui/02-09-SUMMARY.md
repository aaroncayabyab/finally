---
phase: 02-trading-workstation-ui
plan: 09
subsystem: ui
tags: [react, recharts, treemap, zustand, resizeobserver, oklab, vitest]
requires:
  - phase: 02-trading-workstation-ui
    provides: "02-03 derivePortfolio/LivePosition, accountStore resources, selectionStore; 02-01 marketStore; 02-02 Panel/PanelState/Skeleton and formatters; 02-05 Heatmap frame, HEAT_COLOR_MS/TREEMAP_RELAYOUT_MS and useThrottledValue"
provides:
  - "lib/portfolio/heatmap.ts: HEAT_CLAMP_PCT, heatColor (clamped diverging color-mix in oklab), computeSizes, heatLayoutStore and startHeatLayout"
  - "hooks/useElementSize.ts: ResizeObserver-fed element size via a ref callback"
  - "features/heatmap/Heatmap.tsx: the finished Holdings map (Recharts Treemap, SVG tiles, tooltip, legend, awaiting-price list, skeleton, error and empty states)"
  - "Test ids heatmap-tile-TICKER with data-pnl-sign and data-selected"
affects: [02-10, phase-03-chat]
actuals:
  tokens: 7642       # chars/4 over the 5 files changed (30,568 chars)
  tasks: 2
  commits: 4
plan_head_before: aadfc0370bd112bbb84f72d07226b7921ef4203e
plan_head_after: 6bf51b5ebbb5e019f3d2a2b3d426995ea5adb1af
tech-stack:
  added: []
  patterns:
    - "Layout split from color: the treemap's data array (names and sizes) changes only on relayout; colors and labels come from the tile renderer's closure over the throttled live portfolio"
    - "A vanilla store fed by store subscriptions and an interval, started and stopped by one useEffect(() => startX(), [])"
    - "Measured numeric chart size from a ResizeObserver ref callback with React 19 ref cleanup; the chart sits in an absolute layer so it cannot feed back into the measurement"
    - "Hover outlines through CSS group-hover on SVG, no React hover state"
key-files:
  created:
    - frontend/lib/portfolio/heatmap.ts
    - frontend/lib/portfolio/heatmap.test.ts
    - frontend/hooks/useElementSize.ts
    - frontend/features/heatmap/Heatmap.test.tsx
  modified:
    - frontend/features/heatmap/Heatmap.tsx
key-decisions:
  - "startHeatLayout also relays out at once when a held ticker gains or loses its price (a marketStore subscription comparing the priced-ticker set), so a newly priced holding is never missing from both the plot and the awaiting-price list for up to 5 s; ordinary ticks still never write the store"
  - "The throttled live view is used only while it has the same tickers as the live one; after a refetch adds or drops a position the live view stands in until the throttle catches up, so a new tile is never drawn uncolored"
  - "heatColor returns the plain heat-0 token when the mix rounds to 0.0%, otherwise color-mix(in oklab, heat-0, pole N%) with N to one decimal; the poles are the 100% mixes"
  - "A leaf squeezed below zero size by the 2 px node gap still renders its (empty) tile group, so its test id and selection state exist; dimensions are clamped at 0"
  - "The awaiting-price list reads the unthrottled live portfolio, which matches the layout store because both react to the same price change"
patterns-established:
  - "Treemap tiles: depth 0 renders an empty <g>; leaves render one <g data-testid=heatmap-tile-T> with fill, hover outline, selected outline and size-gated labels"
requirements-completed: [PFUI-01]
coverage:
  - id: D1
    description: "Diverging OKLab heat scale: neutral at 0% and null, poles at ±5%, clamped beyond, linear in between"
    requirement: PFUI-01
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/heatmap.test.ts#heatColor (4 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Frozen tile sizes: server order, market value, unpriced left out; recomputed on refetch, on a price gained or lost and every TREEMAP_RELAYOUT_MS, never on an ordinary tick; cleanup releases the subscriptions and interval"
    requirement: PFUI-01
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/heatmap.test.ts#computeSizes and startHeatLayout (9 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Holdings map states: skeleton before data, load error with Retry, zero-position empty state with no treemap mounted"
    requirement: PFUI-01
    verification:
      - kind: unit
        ref: "frontend/features/heatmap/Heatmap.test.tsx#shows one full-plot skeleton / load error / empty state"
        status: pass
    human_judgment: false
  - id: D4
    description: "One tile per priced position with data-pnl-sign up/down/flat, ticker and signed % labels, labels hidden on tiny tiles, unpriced tickers listed as awaiting price, click-to-select with data-selected, tooltip and legend"
    requirement: PFUI-01
    verification:
      - kind: unit
        ref: "frontend/features/heatmap/Heatmap.test.tsx (7 populated-state tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Tiles stay legible and do not reorder between ticks with 1, 5 and 15 positions; a single position fills the plot; tooltip, hover and selection look right in a real browser"
    requirement: PFUI-01
    verification: []
    human_judgment: true
    rationale: "Squarified layout, label legibility and visual stability need real dimensions and a real browser; jsdom has no layout (plan Task 2 human-check, UI-SPEC backstop rows)"
duration: 5min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 09: Holdings Map Heatmap Summary

**Recharts treemap of priced positions with frozen market-value sizes (relayout only on refetch, price gained or lost, or every 5 s), tile colors from a clamped diverging `color-mix(in oklab, ...)` scale throttled to 1 Hz, size-gated SVG labels, tooltip, legend, click-to-select, an awaiting-price list and skeleton, error and empty states.**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-15T20:14:32Z
- **Completed:** 2026-12-15T20:19:33Z
- **Tasks:** 2
- **Files modified:** 5 (4 created, 1 modified)

## Accomplishments

- `heatColor` maps unrealized P&L % onto heat-0 → heat-up (0 to +5%) or heat-0 → heat-down (0 to −5%), clamped, as a CSS `color-mix` in OKLab. Exactly 0% and null give the neutral token.
- `heatLayoutStore` and `startHeatLayout` freeze tile sizes. The store is written only when tickers or sizes really change, so equal inputs give an identical squarified layout and tiles cannot reorder between ticks.
- `useElementSize` measures the plot with a `ResizeObserver` (set only in the observer callback, disconnected through the React 19 ref cleanup), and the treemap gets numeric width and height (RESEARCH A4 fallback taken up front).
- `Heatmap.tsx` keeps the 288 px "Holdings map" Panel and `heatmap` test id. It renders a memoized `Treemap` (`isAnimationActive={false}`, `nodeGap={2}`, `dataKey="size"`), SVG tiles with `heatmap-tile-TICKER`, `data-pnl-sign` and `data-selected`, a 1 px white/40% hover outline, a 2 px inset accent outline when selected, white labels hidden below 32x20 (all) and 56x36 (% line), a tooltip card (Qty, Value, Weight, Unrealized P&L), the 96x8 OKLab legend with "−5%" and "+5%", and "Not shown, awaiting price: …" for unpriced holdings. The plot is `role="img"` with an aria-label such as "Holdings map, 3 positions".

## Task Commits

1. **Task 1: Heat color scale and the frozen treemap layout store**
   - RED: `214eba3` (test)
   - GREEN: `40bda4a` (feat)
2. **Task 2: Heatmap panel**
   - RED: `43b0442` (test)
   - GREEN: `6bf51b5` (feat)

## TDD Gate Compliance

Each task has a `test(02-09)` RED commit followed by a `feat(02-09)` GREEN commit. No refactor commits were needed.

- **Task 1 RED** used a contract-typed skeleton of `heatmap.ts`, committed with the test, so failures are assertions, not import errors. 10 of 13 tests failed. The 3 that passed are guards the skeleton satisfies by doing nothing: the neutral color at 0%/null, "ignores price ticks between relayouts" and "writes nothing when a relayout gives the same sizes".
- **Task 2 RED** ran against the 02-05 frame, which renders only the Panel and its skeleton. 8 of 9 failed. The skeleton test passed, as expected.
- Evidence was captured per target with Vitest's JUnit reporter (`-t` pattern, `--outputFile` into `.gsd/tdd-evidence/02-09/`). `check tdd-red-evidence` classified every record `RED_EVIDENCE_OK` (`target_test_failed`):

| Record | Target | Failed on |
|---|---|---|
| task1-red-color | heatColor > reaches the profit pole at +5% and clamps beyond it | expected the 100% heat-up mix, got `var(--color-heat-0)` |
| task1-red-sizes | computeSizes > keeps server order and sizes each tile by its market value | expected TSLA, AAPL, MSFT sizes, got empty |
| task1-red-refetch | startHeatLayout > recomputes at once when the portfolio is refetched | expected tickers [AAPL, TSLA], got [] |
| task1-red-cleanup | startHeatLayout > stops listening and clears its interval on cleanup | expected 1 pending timer, got 0 |
| task2-red-empty | Heatmap > shows the empty state and mounts no treemap with zero positions | no "Nothing to map yet" text |
| task2-red-tiles | Heatmap > draws one tile per priced position, signed by its P&L | no `heatmap-tile-AAPL` |
| task2-red-awaiting | Heatmap > leaves an unpriced position out and lists it as awaiting price | no `heatmap-tile-AAPL` |
| task2-red-select | Heatmap > selects a ticker on tile click and marks the selected tile | no `heatmap-tile-TSLA` |
| task2-red-legend | Heatmap > shows the color legend from -5% to +5% | no "−5%" text |

Semantic assessment: every target ran and failed on its planned assertion, the missing behavior. None failed on an import, collection or fixture fault. The tooltip hover test was added in the GREEN commit and passed at once. It covers the tooltip, which the RED set did not.

## Files Created/Modified

- `frontend/lib/portfolio/heatmap.ts`: `HEAT_CLAMP_PCT`, `heatColor`, `computeSizes`, `heatLayoutStore`, `startHeatLayout`
- `frontend/lib/portfolio/heatmap.test.ts`: 13 tests (color scale, sizes, layout store with fake timers)
- `frontend/hooks/useElementSize.ts`: ResizeObserver-fed `[ref, { width, height }]`
- `frontend/features/heatmap/Heatmap.tsx`: the finished Holdings map
- `frontend/features/heatmap/Heatmap.test.tsx`: 10 tests (skeleton, error, empty, signed tiles, labels, tiny tile, awaiting price, selection, tooltip, legend)

## Decisions Made

See `key-decisions` in the frontmatter. The main ones:

- The layout store also relays out at once when a held ticker gains or loses a price.
- The throttled view is used only while its tickers match the live view.
- Tiles squeezed to zero size keep their group.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Immediate relayout when a held ticker gains or loses its price**
- **Found during:** Task 1
- **Issue:** With relayout only on refetch or every 5 s, a holding whose first price arrives would be neither a tile nor in the "awaiting price" list for up to 5 s, which breaks the "unpriced holdings are listed, not hidden" honesty rule.
- **Fix:** `startHeatLayout` also subscribes to `marketStore` and recomputes only when the set of priced held tickers changes. Ordinary ticks still never write the store.
- **Files modified:** `frontend/lib/portfolio/heatmap.ts`
- **Verification:** "relays out at once when a held ticker gains its first price" and "ignores price ticks between relayouts" both pass; the cleanup test confirms the extra subscription is released.
- **Committed in:** `40bda4a`

**2. [Rule 1 - Bug] Zero-size leaf tiles disappeared**
- **Found during:** Task 2
- **Issue:** With `nodeGap={2}`, a very small position gets a non-positive width or height. The first renderer returned a bare `<g/>`, so the tile lost its test id and selection state.
- **Fix:** Leaves always render their tile group, with dimensions clamped at 0; only the depth-0 root renders an empty `<g/>`.
- **Files modified:** `frontend/features/heatmap/Heatmap.tsx`
- **Verification:** "hides every label on a tile too small to hold one" passes.
- **Committed in:** `6bf51b5`

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 bug)
**Impact on plan:** Both keep the heatmap honest and stable. No new dependencies or files outside `files_modified`.

## Issues Encountered

- Vitest's `-t` takes a regular expression, so a test name containing `+5%` did not match and the first RED capture ran zero tests (classified `unexpected_green`). The capture was rerun with a plain substring pattern and classified `RED_EVIDENCE_OK`.
- Vitest's JUnit reporter writes to `frontend/.vitest/junit/` by default, which is not gitignored. That stray directory was deleted, and later captures used `--outputFile` into the ignored evidence directory.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 02-10 can profile the heatmap via `HEAT_COLOR_MS` and `TREEMAP_RELAYOUT_MS` and use the `heatmap-tile-TICKER` attributes in its conformance and E2E checks.
- Visual backstops remain for the human check: legibility and stability with 1, 5 and 15 positions, the single-tile fill, and hover and selection in a real browser.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 5 source and test files and the SUMMARY exist; commits 214eba3, 40bda4a, 43b0442 and 6bf51b5 are ancestors of HEAD. Plan verification: full Vitest suite 277/277 passed (20 files), scoped ESLint over features/heatmap, lib and hooks clean, tsc --noEmit clean; all acceptance greps >= 1.
