---
phase: 02-trading-workstation-ui
plan: 07
subsystem: ui
tags: [react, nextjs, zustand, tailwind, vitest, testing-library]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-03 useLivePortfolio, derivePortfolio, trade action, validation and formatters; 02-05 Header, PositionsTable and TradeBar frames mounted by Workstation; 02-02 Button, Input, Panel, PanelState, Skeleton, Toaster primitives"
provides:
  - "Header with the live total (Display 28 tabular), cash and signed unrealized P&L with percent"
  - "Live positions table with server order, sticky header, empty/loading/error states and row selection"
  - "Trade bar with click-time validation, one trade per click, server-confirmed toasts, verbatim errors and selection prefill"
affects: [02-10 reset button in the header right-hand group, phase 03 chat actions refetching the portfolio, E2E trade scenarios]

actuals:
  tokens: 12500
  tasks: 3
  commits: 3
plan_head_before: aadfc0370bd112bbb84f72d07226b7921ef4203e
plan_head_after: 40e64383ae9847b405a37ad5a28585dc856aecc3

tech-stack:
  added: []
  patterns:
    - "Synchronous ref guard (inFlight) in addition to disabled state, so two clicks in one frame send one order"
    - "Store-subscription listener registered in an effect sets React state (prefill), never a setter in the effect body"
    - "Sticky header cells on a native table inside a max-height overflow-auto wrapper"

key-files:
  created:
    - frontend/features/header/Header.test.tsx
    - frontend/features/positions/PositionsTable.test.tsx
    - frontend/features/trade/TradeBar.test.tsx
  modified:
    - frontend/features/header/Header.tsx
    - frontend/features/positions/PositionsTable.tsx
    - frontend/features/trade/TradeBar.tsx

key-decisions:
  - "Header shows dashes (not skeletons) for all three stats when the portfolio failed to load with no data; the positions panel carries the error and Retry"
  - "Positions scroll wrapper is capped at 392 px (32 px header plus ten 36 px rows) so the sticky header has a body to scroll under"
  - "Emptying the trade ticker field clears the edited flag, so selections prefill it again; otherwise a single edit would block prefill for the whole session"
  - "Flat P&L is muted ink in the header and regular ink in the table, so zero values read as neutral, not as missing"

patterns-established:
  - "Trade confirmation strictly after 2xx: toast text built from the TradeResult (quantity, ticker, price), never from the live price"
  - "Inline action errors: role alert on the message container, single-line truncate with the full text in title"

requirements-completed: [UI-04, UI-08, UI-02, PFUI-03, PFUI-04]

coverage:
  - id: D1
    description: "Header shows live total, cash and signed unrealized P&L with percent, skeletons before data, dashes for unpriced holdings"
    requirement: UI-04
    verification:
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#values the account at live prices and updates in place on every tick"
        status: pass
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#shows skeletons until both the portfolio and the first price event have arrived"
        status: pass
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#shows a dash for the total and the P&L when a held ticker has no price, keeping cash"
        status: pass
    human_judgment: false
  - id: D2
    description: "Positions table: live values in server order, empty/loading/error states, 0.0001-share and zero-P&L boundaries, unpriced dashes, selection"
    requirement: PFUI-03
    verification:
      - kind: unit
        ref: "frontend/features/positions/PositionsTable.test.tsx (8 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Trade bar: click-time validation, one trade per click, no Enter-key trades, no fill before 2xx, verbatim errors, prefill rules"
    requirement: PFUI-04
    verification:
      - kind: unit
        ref: "frontend/features/trade/TradeBar.test.tsx (16 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "A 7-figure total fits the header Display line and the positions columns at 1280 px without clipping"
    verification:
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#renders a 7-figure total in full with grouping"
        status: pass
    human_judgment: true
    rationale: "Clipping depends on real font metrics and layout, which jsdom does not compute (plan backstop)"
  - id: D5
    description: "Full trade loop against the real backend: buy shows Buying… then a toast and the new position; an oversized sell shows Insufficient shares inline"
    verification: []
    human_judgment: true
    rationale: "Needs the built app and a running backend in a browser, which the sandbox cannot serve"

duration: 5min
completed: 2026-12-15
status: complete
---

# Phase 02 Plan 07: Header, Positions Table and Trade Bar Summary

**Live header total/cash/P&L and positions table valued in the browser via useLivePortfolio, plus a trade bar that validates on click, sends exactly one order per click, confirms only from the server's fill and prefills from selection without overwriting typing**

## Performance

- **Duration:** about 5 min
- **Started:** 2026-12-15T20:12:18Z
- **Completed:** 2026-12-15T20:17:02Z
- **Tasks:** 3
- **Files modified:** 6 (3 created, 3 modified)

## Accomplishments

- `Header` replaces its stat skeletons with live values once both the portfolio and the first SSE event have arrived: `header-total` in 28 px semibold `tabular-nums whitespace-nowrap`, `header-cash`, and `header-pnl` with the glyphed signed money and the 12 px signed percent, colored by sign. Unpriced holdings show a muted "—" for the total and P&L while cash stays; a failed portfolio load shows dashes. The right-hand group still holds only the status pill, ready for 02-10's Reset button.
- `PositionsTable` renders a native table in server order with a sticky 32 px header, 36 px rows, a 640 px minimum width and a scroll wrapper (vertical past ten rows, horizontal on narrow widths). P&L and % carry sign, glyph and color; unpriced positions show "—" in the three price-derived cells. It covers loading skeletons, the load error with Retry, the "No positions yet" empty state and the bare count after the title. Row click (and a ticker button for keyboard users) calls `selectTicker`; the selected row gets the accent bar and `glow-selected`.
- `TradeBar` has the ticker (mono, uppercased, `maxLength` 8) and quantity (`inputMode="decimal"`) fields, Buy/Sell labelled with the ticker when valid, and the `trade-message` area. There is no `form` and no key handler. Validation runs on click and sets `aria-invalid` on the failing field. While a trade is in flight a ref guard, disabled buttons, "Buying…"/"Selling…" and read-only inputs keep it to one order. The toast "Bought 10 AAPL at $190.00" comes from the server's `TradeResult`, and only after a 2xx. Server `detail` is shown verbatim with `role="alert"`. Prefill subscribes to `selectionStore` and skips when in flight, focused or edited.

## Task Commits

1. **Task 1: Header with the live total, cash and unrealized P&L** - `9697fa4` (feat)
2. **Task 2: Live positions table with selection and its empty, loading and error states** - `30a5843` (feat)
3. **Task 3: Trade bar: click-time validation, one trade per click, prefill and verbatim server errors** - `40e6438` (feat)

## Files Created/Modified

- `frontend/features/header/Header.tsx`: live stats from `useLivePortfolio`, skeleton/unavailable/live modes
- `frontend/features/header/Header.test.tsx`: 7 tests (skeleton gating, live update in place, unpriced, zero positions, 7-figure total, load error, brand and pill)
- `frontend/features/positions/PositionsTable.tsx`: table, states, count, selection
- `frontend/features/positions/PositionsTable.test.tsx`: 8 tests
- `frontend/features/trade/TradeBar.tsx`: fields, buttons, validation, in-flight lock, toast, errors, prefill
- `frontend/features/trade/TradeBar.test.tsx`: 16 tests, including both prohibitions and a same-frame double click

## Verification

- `npm --prefix frontend test -- features/header`: 7 passed
- `npm --prefix frontend test -- features/positions`: 8 passed
- `npm --prefix frontend test -- features/trade`: 16 passed
- `npm --prefix frontend run lint -- features/header features/positions features/trade`: clean
- `npm --prefix frontend run typecheck`: clean
- `npm --prefix frontend test` (full suite): 21 files, 285 tests passed
- Acceptance greps: `useLivePortfolio(`, `header-total`, `header-pnl` in Header (1 each); `No positions yet` (1), `sticky` (2), `selectTicker(` (2) in PositionsTable; `selectionStore.subscribe` (1), `<form` (0), `trade-message` (1) in TradeBar
- Guard mutation checks: removing the `inFlight` ref guard fails the same-frame double-click test, and clearing the quantity before the response fails the no-early-fill test

## Decisions Made

See `key-decisions` in the frontmatter.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] Same-frame double click test**
- **Found during:** Task 3
- **Issue:** The planned `userEvent.dblClick` test passed even with the `inFlight` ref guard removed, because userEvent lets React re-render (and disable the button) between the two clicks. Prohibition coverage for "one click sends one trade" therefore had no teeth against the ref.
- **Fix:** Added a test that fires Buy and Sell in one `act`, before React re-renders, and asserts one POST and one toast. A mutation run confirmed it fails without the ref guard.
- **Files modified:** `frontend/features/trade/TradeBar.test.tsx`
- **Committed in:** `40e6438`

**2. [Rule 1 - Spec gap] Edited flag released when the ticker field is emptied**
- **Found during:** Task 3
- **Issue:** Read literally, "an edited flag set by the change handler and cleared by a prefill" never clears once set, because the flag itself blocks every prefill. One edit would disable prefill for the rest of the session.
- **Fix:** The change handler sets `edited` to `next !== ""`, so clearing the field re-enables prefill. A field with text the user typed is still never overwritten (tested).
- **Files modified:** `frontend/features/trade/TradeBar.tsx`
- **Committed in:** `40e6438`

---

**Total deviations:** 2 auto-fixed (1 missing critical test coverage, 1 spec gap)
**Impact on plan:** Both tighten the plan's own intent. Exported component names and props are unchanged, so `Workstation.tsx` mounts them as before.

## Issues Encountered

- The first version of the deferred-response helper held the request before the `mockApi` stub saw it, so the call was not recorded while pending. The helper now records the call first and holds only the response.

## Known Stubs

None.

## User Setup Required

None. No external service configuration required.

## Next Phase Readiness

- 02-10 can add the Reset button after the status pill in the header's right-hand group.
- Human backstop checks still to do in the built app: 7-figure values at 1280 px, and the real buy/oversized-sell loop against the backend.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All created files exist on disk, and task commits 9697fa4, 30a5843, 40e6438 plus the SUMMARY commit d864e15 are ancestors of HEAD.
