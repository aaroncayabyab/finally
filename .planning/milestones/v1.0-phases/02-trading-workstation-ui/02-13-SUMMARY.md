---
phase: 02-trading-workstation-ui
plan: 13
subsystem: ui
tags: [react, zustand, sse, vitest, flash-animation, gap-closure]

requires:
  - phase: 02-trading-workstation-ui
    provides: "marketStore and priceStream (02-02/02-07), FlashPrice flash rules (02-06), Header live stats (02-08), MainChart (02-10)"
provides:
  - "MarketState.received: set by any applied SSE event, including an empty {\"prices\": []}, never reset"
  - "useStreamReceived() hook in frontend/lib/market/marketStore.ts"
  - "Header and FlashPrice leave skeletons once the stream delivered any event (closes review WR-03)"
  - "Main chart FlashPrice keyed by the selected ticker, so a selection switch never flashes (closes review WR-02)"
affects: [02-14, phase-02-verification, e2e-tests]

actuals:
  tokens: 14365
  tasks: 2
  commits: 4
plan_head_before: 591f7af64d52bc7fb79b37aaf50329917ba10fde
plan_head_after: 2626a3f6a8ac0c047a840c05543b758e2fc51dee

tech-stack:
  added: []
  patterns:
    - "Separate 'stream delivered an event' (received) from 'newest price timestamp' (firstTickAt)"
    - "Remount a live price cell with key={entity} when the entity it shows changes, so flashes only reflect real ticks"

key-files:
  created: []
  modified:
    - frontend/lib/market/marketStore.ts
    - frontend/lib/market/marketStore.test.ts
    - frontend/features/header/Header.tsx
    - frontend/features/header/Header.test.tsx
    - frontend/components/FlashPrice.tsx
    - frontend/components/livePrice.test.tsx
    - frontend/features/chart/MainChart.tsx
    - frontend/features/chart/MainChart.test.tsx

key-decisions:
  - "applyEvent always writes the first event ever (even empty, non-baseline), so received is set; later no-op events still write nothing"
  - "received is never reset on reconnect: cells keep their dimmed prices, matching the 02-06/02-10 resilience behaviour"
  - "firstTickAt keeps its meaning, so the P&L chart flat line (02-11) is unchanged"

patterns-established:
  - "useStreamReceived() is the readiness check for anything that needs 'the stream has spoken', not firstTickAt"

requirements-completed: [MKT-02, MKT-04, UI-04, UI-07]

coverage:
  - id: D1
    description: "Header leaves its skeletons after an empty first SSE event and shows $10,000.00 total and cash and $0.00 P&L (WR-03)"
    requirement: UI-04
    verification:
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#leaves the skeletons after an empty first price event"
        status: pass
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#shows skeletons until both the portfolio and the first price event have arrived"
        status: pass
    human_judgment: false
  - id: D2
    description: "marketStore.received flag: false initially, set by an empty baseline or non-baseline event, never reset; firstTickAt unchanged in meaning"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/lib/market/marketStore.test.ts#received"
        status: pass
    human_judgment: false
  - id: D3
    description: "FlashPrice renders its price after an empty first event and keeps a skeleton before any event"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/components/livePrice.test.tsx#renders the price after an empty first event"
        status: pass
      - kind: unit
        ref: "frontend/components/livePrice.test.tsx#renders a skeleton before the first SSE event, even with a price"
        status: pass
    human_judgment: false
  - id: D4
    description: "Switching the main chart from AAPL $190 to NVDA $500 does not flash; the next NVDA tick to $501 flashes up (WR-02)"
    requirement: MKT-04
    verification:
      - kind: unit
        ref: "frontend/features/chart/MainChart.test.tsx#does not flash the price when switching tickers"
        status: pass
    human_judgment: false
  - id: D5
    description: "02-06 flash rules unchanged: no flash on first paint, reconnect baseline, while not connected, or unchanged text; up/down flashes"
    requirement: MKT-02
    verification:
      - kind: unit
        ref: "frontend/components/livePrice.test.tsx#FlashPrice"
        status: pass
    human_judgment: false

duration: 3min
completed: 2026-12-15
status: complete
---

# Phase 02 Plan 13: Stream-received flag and keyed main-chart price Summary

**A `received` flag in the market store, set by any SSE event including an empty `{"prices": []}`, now drives the header's live mode and FlashPrice's skeleton (WR-03). The main chart's price cell is keyed by the selected ticker, so switching tickers no longer flashes (WR-02).**

## Performance

- **Duration:** about 3 min
- **Started:** 2026-12-15T21:56:44Z
- **Completed:** 2026-12-15T21:58:42Z
- **Tasks:** 2
- **Files modified:** 8

## Accomplishments
- WR-03 closed: with nothing priced, the backend's empty connect-time state now takes the header from skeletons to $10,000.00 / $10,000.00 / $0.00. Before this fix the header stayed in skeletons. The new test drives the real stream through `FakeEventSource`.
- `MarketState.received` and `useStreamReceived()` added. `firstTickAt` keeps its meaning, so the P&L flat line from plan 02-11 is unaffected.
- WR-02 closed: `key={selected}` on the main chart's `FlashPrice` remounts the cell per ticker. A switch shows the new price with no flash, and the next real tick still flashes.
- The 02-06 flash rules and every existing header, chart and live-price test still pass. The full suite reports 360 passed and 1 skipped (baseline 354 plus 6 new tests). Lint and tsc exit 0.

## Task Commits

1. **Task 1 (tracer): empty first SSE event takes the header to live values**
   - RED `119cdf6` (test)
   - GREEN `b85893a` (fix)
2. **Task 2: FlashPrice keys on the delivered event; no flash on a main-chart switch**
   - RED `d9b69dc` (test)
   - GREEN `2626a3f` (fix)

No refactor commits were needed.

## TDD Evidence

- **Task 1 RED:** `npm --prefix frontend test -- features/header lib/market` gave 4 failed and 52 passed. The header test failed because `header-total` could not be found while the banner was still in skeletons. All three `received` tests failed on their assertions (`received` was `undefined`). Semantic assessment: each target test ran and failed on its planned assertion. There were no load or syntax errors.
- **Task 1 GREEN:** the same command gave 56 passed. The tracer gate re-ran `<verify>` after the commit and it passed.
- **Task 2 RED:** the scoped command gave 2 failed and 82 passed. In the FlashPrice test, `price-AAPL` could not be found because the cell was still a skeleton. In the MainChart test, `main-chart-price` had the class `flash-up` after the switch. Semantic assessment: both failures are the planned defects (WR-03 and WR-02).
- **Task 2 GREEN:** the scoped command gave 84 passed. The full gate passed: lint 0, tsc 0, and Vitest 360 passed with 1 skipped.
- The RED records were not written as classifier JSON files. This plan is not `type: tdd` and `workflow.tdd_mode` is off. The SUMMARY entries above are the durable record.

## Files Created/Modified
- `frontend/lib/market/marketStore.ts`: adds the `received` state, which the first event always writes, and the `useStreamReceived` hook
- `frontend/lib/market/marketStore.test.ts`: adds the `received` describe block (3 tests)
- `frontend/features/header/Header.tsx`: live mode now keys on `useStreamReceived()`; the unused zustand import is removed
- `frontend/features/header/Header.test.tsx`: adds the real-stream empty-event test, a priceStream reset in `beforeEach`/`afterEach`, and `received` in `tick()`
- `frontend/components/FlashPrice.tsx`: the skeleton keys on `useStreamReceived()`; the flash logic is untouched
- `frontend/components/livePrice.test.tsx`: adds the empty-first-event test and sets `received` in `started()`
- `frontend/features/chart/MainChart.tsx`: adds `key={selected}` to the header `FlashPrice`
- `frontend/features/chart/MainChart.test.tsx`: adds the no-flash-on-switch test and sets `received` in `stream()`

## Decisions Made
- `applyEvent`'s early return now also requires `state.received`, so the first event ever, even an empty non-baseline one, sets `received`. After that, a no-op non-baseline event still writes nothing, and the existing "writes nothing for an identical event" test still holds.
- `received` is never reset, as the plan's flagged assumptions describe.

## Deviations from Plan

None. The plan was executed as written.

## Issues Encountered
None. Plans 02-11 and 02-12 ran in parallel on other files. The full gate in this worktree was green, so no re-run was needed.

## Known Stubs
None.

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- WR-02 and WR-03 are closed in code and tests. Plan 02-14 owns the static export rebuild that ships these changes.
- Flagged and left as is (outside WR-03): when every event is empty, `lastTickAt` stays null, so the P&L chart draws no live tail. The header still shows the totals.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

- All 8 modified files exist; commits 119cdf6, b85893a, d9b69dc, 2626a3f are ancestors of HEAD
- Acceptance greps: received: false=1, received: true=1, export useStreamReceived=1, Header useStreamReceived=2, key={selected}=1, FlashPrice useStreamReceived=2, firstTickAt !== null in Header+FlashPrice=0
- Plan verification: scoped tests 84 passed; lint 0, typecheck 0, full Vitest 360 passed / 1 skipped
