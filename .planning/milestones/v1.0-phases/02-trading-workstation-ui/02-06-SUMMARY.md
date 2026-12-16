---
phase: 02-trading-workstation-ui
plan: 06
subsystem: ui
tags: [react, zustand, svg, sparkline, flash-animation, watchlist, vitest, a11y]
requires:
  - phase: 02-trading-workstation-ui
    provides: "02-01 marketStore (usePrice, useSeries, useEpoch, useConnStatus, firstTickAt), priceStream, FakeEventSource and mockApi; 02-02 formatters, Panel/PanelState/Button/IconButton/Input/Skeleton, flash-up/flash-down/highlight-accent/glow-selected classes; 02-03 round2, addTicker/removeTicker, tickerError/normalizeTicker/TICKER_MAX_LENGTH, selectionStore"
provides:
  - "FlashPrice (components/FlashPrice.tsx): price cell that flashes only on a displayed-string change, epoch- and status-aware, restart by remove/reflow/add, cleared on animationend, skeleton before the first SSE event"
  - "ChangeChip (components/ChangeChip.tsx): signed change % (and optional $) vs a reference, sign/glyph/ink from one rounding, nullLabel"
  - "sparkPath and sparkSign (lib/market/sparkPath.ts): pure time-scaled sparkline geometry and color"
  - "Sparkline (components/Sparkline.tsx): memoized 72x24 SVG over useSeries(ticker), dashed midline placeholder"
  - "WatchlistRow, AddTickerForm and the finished WatchlistPanel (features/watchlist/)"
affects: [02-08, 02-10, phase-03-chat]
actuals:
  tokens: 14099      # chars/4 over the 11 files changed (56,394 chars)
  tasks: 3
  commits: 6
plan_head_before: f4e83d89115fb46b3b6d87b3119af0e3e9a6a6d8
plan_head_after: 5991390f1a6e21ad5d6ddf1f0dff5e54a77093cc
tech-stack:
  added: []
  patterns:
    - "Imperative DOM class restarts (remove, reflow, add) in layout effects with no React state, ended by a native animationend listener"
    - "Stable callbacks from the panel (selectTicker itself, useCallback handlers) so memoized rows skip re-rendering"
    - "Panel-owned single message line shared by add errors, the duplicate notice and remove failures (latest wins)"
    - "A ref guards in-flight submits synchronously so a double click sends one request"
    - "RED evidence via Vitest's JUnit reporter (TAP mangles multi-line jest-dom messages)"
key-files:
  created:
    - frontend/components/FlashPrice.tsx
    - frontend/components/ChangeChip.tsx
    - frontend/components/livePrice.test.tsx
    - frontend/components/Sparkline.tsx
    - frontend/components/Sparkline.test.tsx
    - frontend/lib/market/sparkPath.ts
    - frontend/lib/market/sparkPath.test.ts
    - frontend/features/watchlist/WatchlistRow.tsx
    - frontend/features/watchlist/AddTickerForm.tsx
    - frontend/features/watchlist/WatchlistPanel.test.tsx
  modified:
    - frontend/features/watchlist/WatchlistPanel.tsx
key-decisions:
  - "FlashPrice reads firstTickAt with an inline useStore selector (marketStore has no hook for it and is outside this plan's files)"
  - "The row's highlight glow is a React-managed class (so re-renders keep it) plus an imperative restart keyed on a per-request counter; animationend on the row itself (not a bubbled price flash) clears it"
  - "Remove failure renders in the shared message line with the watchlist-add-error test id and role=alert; the duplicate notice uses watchlist-add-notice"
  - "Selection moves after removal only if the removed ticker is still selected when the DELETE and refetch finish, so a selection made meanwhile is never overridden"
  - "WatchlistPanel takes an optional className so 02-05's layout can size it; it still mounts as <WatchlistPanel /> with no props"
patterns-established:
  - "Reuse FlashPrice and ChangeChip for every live price and change cell (main chart header, positions table)"
  - "Render isolation test: mock a child component with a counting stand-in that keeps its store subscription and test id"
requirements-completed: [MKT-01, MKT-02, MKT-03, MKT-04, UI-02, UI-03]
coverage:
  - id: D1
    description: "FlashPrice flashes up or down only on a displayed-string change, never on first paint, an epoch baseline, an unchanged string or while reconnecting/offline; restarts on every change; clears on animationend; dims to 60% off-line; skeleton before the first event"
    requirement: MKT-02
    verification:
      - kind: unit
        ref: "frontend/components/livePrice.test.tsx#FlashPrice (10 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "ChangeChip shows round2 change % with sign, glyph and up/down/muted ink, optional signed $, and its null label"
    requirement: UI-02
    verification:
      - kind: unit
        ref: "frontend/components/livePrice.test.tsx#ChangeChip (6 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Sparkline geometry on a true time axis with inset, flat midline and shared-timestamp handling; strict up/down color; placeholder below 2 points; path recomputed only for its own ticker"
    requirement: MKT-01
    verification:
      - kind: unit
        ref: "frontend/lib/market/sparkPath.test.ts (10 tests)"
        status: pass
      - kind: unit
        ref: "frontend/components/Sparkline.test.tsx (7 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Watchlist states (10 skeleton rows, load error with Retry, empty with add form, null-price row), server order and count, ticker column min width with title"
    requirement: MKT-01
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#states (5 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Add and remove: uppercase input, Enter/Esc, client validation, duplicate notice and highlight, one POST per add with Adding…, verbatim server errors, DELETE with in-flight disable, 404 as removed, remove failure copy, held tooltip"
    requirement: MKT-03
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#adding (5 tests), #removing (6 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Row selection by click, Enter or Space (aria-pressed, data-selected) and selection hand-off to the row that took the removed row's place"
    requirement: MKT-04
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#selection (2 tests)"
        status: pass
    human_judgment: false
  - id: D7
    description: "An SSE event changing one ticker re-renders only that row's subtree"
    requirement: UI-03
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#render isolation"
        status: pass
    human_judgment: false
  - id: D8
    description: "Visual result: flash fade, accent bar and glow, hover-revealed remove control, 10 rows of 52 px fitting the desktop viewport, list scrolling under a pinned add form"
    verification: []
    human_judgment: true
    rationale: "jsdom does not lay out or animate; the look and fit need the end-of-phase human check in plan 02-10"
duration: 9min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 06: Live-price primitives and the finished watchlist Summary

**The watchlist now streams prices: each row shows its ticker, a 72x24 time-scaled SVG sparkline, a price that flashes only when the displayed string changes (never on first paint, a reconnect baseline or while offline), and a signed change chip. It adds tickers (validated, one request in flight, duplicates highlighted, server errors verbatim), removes them, and passes the selection on. Each tick re-renders only the rows whose ticker changed.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-15T19:58:21Z
- **Completed:** 2026-12-15T20:07:20Z
- **Tasks:** 3
- **Files modified:** 11 (10 created, 1 modified)

## Accomplishments

- **FlashPrice:**
  - A layout effect compares the new displayed string with refs holding the last string, number and epoch.
  - It flashes only when a previous string exists, the epoch is the same, the status is `connected` and the string differs. Direction comes from the raw numbers.
  - The restart is remove, reflow (`offsetWidth`), add. A native `animationend` listener ends it. There are no timers.
  - It renders a 64x14 skeleton until the stream's first event, and sits at 60% opacity while reconnecting or offline.
- **ChangeChip:** shows `round2((price − ref) / ref × 100)` with the sign, glyph and ink all taken from that rounding. `showDollar` puts the signed dollar change first, with a single glyph. A missing price or reference, or a reference of 0, shows the `nullLabel`.
- **sparkPath and sparkSign:**
  - x is placed by time, or by index when all timestamps are equal.
  - y has a 1.5 px inset; a flat series sits on the midline at y 12.
  - Coordinates are rounded to 2 decimals.
  - Color is up or down only when the last point is strictly above or below the first.
- **Sparkline:** a memoized SVG that recomputes its path only when its ticker's series identity changes. It uses `non-scaling-stroke` and is `aria-hidden`. With fewer than 2 points it draws a dashed midline in `text-border`.
- **WatchlistRow:**
  - A memoized 52 px row with `role="button"`, `aria-pressed` and `data-selected`. Enter or Space selects it, but only when pressed on the row itself.
  - The ticker column is `min-w-16` and truncates, with the full ticker in `title`.
  - The price stack is 96 px wide: FlashPrice over ChangeChip, using the live price or else the REST price.
  - The remove control appears on hover or focus-within, and is always visible on coarse pointers. It is disabled while its removal is in flight, never selects the row, and shows the held-ticker tooltip when the ticker is held.
  - When selected, the row gets the accent left bar, `glow-selected` and the raised fill.
- **AddTickerForm:**
  - The input uppercases as you type, has `maxLength` 8, Esc clears it, and it is read-only while an add is in flight.
  - While an add is in flight the button shows "Adding…" and a ref guard allows only one request.
  - Invalid input shows the validation copy as an alert and sends nothing.
  - A duplicate shows the muted notice, scrolls the existing row into view and highlights it.
  - On success the input clears and the new row is highlighted. A failure shows the server's `detail` verbatim.
- **WatchlistPanel:**
  - States: 10 skeleton rows before load; the error copy with Retry; the empty copy with the add form still shown.
  - Rows follow server order, and the count is in the title.
  - The add form is pinned while the list scrolls.
  - On remove, the next selection is computed before the call and applied with `moveSelection` once the call succeeds. A failed remove shows "Couldn't remove X. Try again." in the shared message line.
- **Tests:** 35 new behavior tests and 10 new sparkPath tests, all green. The suite is 243 tests, of which 242 pass; the failure is the conflict described below. ESLint (React Compiler rules) is clean on `components`, `features/watchlist` and `lib/market`, and `tsc --noEmit` is clean.

## Task Commits

1. **Task 1: FlashPrice and ChangeChip:** RED `ea4e16e` (test), GREEN `417dc22` (feat)
2. **Task 2: sparkPath and Sparkline:** RED `9bf9f2c` (test), GREEN `b44e322` (feat)
3. **Task 3: the finished watchlist:** RED `591e901` (test), GREEN `5991390` (feat)

**Plan metadata:** the docs(02-06) commit that adds this file.

## TDD Gate Compliance

Every task has a `test(02-06)` RED commit followed by a `feat(02-06)` GREEN commit. Tasks 1 and 2 used contract-typed skeletons, so RED failed on assertions rather than imports. Task 3's RED ran against the 02-01 panel. Vitest's `tap-flat` output broke on jest-dom's multi-line messages and the classifier rejected it as malformed TAP. Evidence was therefore captured with `--reporter=junit` on the single target test and classified `RED_EVIDENCE_OK` by `check tdd-red-evidence`:

| Record | Target | Failed on |
|---|---|---|
| task1-red | FlashPrice > flashes up on a higher displayed price, then down on a lower one | `toHaveClass("flash-up")` |
| task1-red-chip | ChangeChip > shows an up change with glyph and up ink | `toHaveTextContent("▲ +1.32%")` |
| task2-red-path | sparkPath > spans the full width and puts the higher value nearer the top | `toBe(true)` on the path prefix |
| task2-red-spark | Sparkline > renders a dashed midline placeholder and no path with fewer than 2 points | `toHaveAttribute("viewBox")` |
| task3-red-select | WatchlistPanel > selection > selects a row by click, Enter or Space | `toHaveAttribute("role", "button")` |
| task3-red-isolation | WatchlistPanel > render isolation > re-renders only the row whose ticker changed | `toBeGreaterThan(0)` render count |

Semantic assessment: each target ran and failed on its planned assertion. None failed on an import, collection or fixture error. The records are in the gitignored `.gsd/tdd-evidence/02-06/`.

## Files Created/Modified

- `frontend/components/FlashPrice.tsx`: flashing price cell
- `frontend/components/ChangeChip.tsx`: signed change chip
- `frontend/components/Sparkline.tsx`: memoized SVG sparkline
- `frontend/lib/market/sparkPath.ts`: pure path and sign
- `frontend/features/watchlist/WatchlistRow.tsx`: one memoized row
- `frontend/features/watchlist/AddTickerForm.tsx`: add form and message line
- `frontend/features/watchlist/WatchlistPanel.tsx`: the panel (rewritten from the 02-01 tracer)
- Tests: `components/livePrice.test.tsx`, `components/Sparkline.test.tsx`, `lib/market/sparkPath.test.ts`, `features/watchlist/WatchlistPanel.test.tsx`

## Decisions Made

See `key-decisions` in the frontmatter. The most visible: a remove failure shares the add form's message line, with the `watchlist-add-error` test id and `role="alert"`. Also, the selection moves after a removal only if the removed ticker is still selected when the call finishes.

## Deviations from Plan

### Unmet acceptance criterion (cross-plan conflict, not fixed: outside this plan's files)

**1. `features/Workstation.test.tsx` fails after this plan**
- **Found during:** Task 3 (full-suite verification)
- **Issue:** The plan has two requirements that conflict:
  - It requires FlashPrice to render a skeleton until the first SSE event, "whatever price the REST entry carries" (UI-SPEC Loading States, and the consideration "price stream before first open").
  - It also requires `Workstation.test.tsx` to keep passing. That file's 02-01 tracer asserts `price-NVDA` shows the REST price `$500.12` before any SSE event (line 59 here, line 66 in 02-05's current copy).

  With the specified skeleton, `price-NVDA` does not exist until the first event, so that one assertion fails. Every later assertion in the test passes.
- **Why not fixed here:** `Workstation.test.tsx` belongs to plan 02-05, which runs in parallel in this wave, and this plan must stay inside its own `files_modified`. Showing the REST price instead would break this plan's own behavior and the UI-SPEC.
- **Fix needed at merge (one line in 02-05's file):** replace `expect(screen.getByTestId("price-NVDA")).toHaveTextContent("$500.12");` with an assertion that the price cell is still a skeleton before the first event, for example `expect(screen.queryByTestId("price-NVDA")).toBeNull();`. The later assertions `$192.50` and `$501.00` already check the streamed prices.
- **Impact:** the plan-level check `npm --prefix frontend test` reports 1 failed and 242 passed until that line changes.

### Minor interpretations

- `maxLength` follows the plan (`TICKER_MAX_LENGTH` = 8, flagged assumption A1), not the UI-SPEC's 7.
- The load error uses the single-sentence copy as the `PanelState` heading, because PanelState needs a heading and the copy contract gives one string.

**Total deviations:** 1 cross-plan conflict (the merge needs a one-line change in 02-05's test), plus 2 minor interpretations.

## Issues Encountered

- Vitest's TAP reporter breaks multi-line assertion messages, so the RED classifier rejected it as malformed TAP. Switching to the JUnit reporter fixed this (see TDD Gate Compliance).

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- 02-08 (main chart, positions) and 02-10 can reuse `FlashPrice`, `ChangeChip`, `sparkPath` and `Sparkline`.
- The orchestrator should apply the one-line `Workstation.test.tsx` change described above when merging this wave.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 11 plan files exist; commits ea4e16e, 417dc22, 9bf9f2c, b44e322, 591e901, 5991390 and dd34acb are on this branch. Plan-level verification: lint and typecheck pass; `npm --prefix frontend test` reports 242 passed, 1 failed (the Workstation.test.tsx cross-plan conflict under Deviations).
