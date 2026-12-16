---
phase: 02-trading-workstation-ui
plan: 12
subsystem: ui
tags: [react, zustand, accessibility, vitest, watchlist, selection]

requires:
  - phase: 02-trading-workstation-ui
    provides: "selectionStore with selectionAfterRemoval and moveSelection (02-03), WatchlistPanel and WatchlistRow (02-06), Workstation shell with SelectionSync (02-10)"
provides:
  - "removeTicker hands the selection to the row that took the removed row's place before the watchlist refetch (closes review WR-01)"
  - "WatchlistRow as a plain container with a real select button (watchlist-select-TICKER, aria-pressed) and a sibling remove button (closes review WR-05)"
  - "Workstation-level removal hand-off regression with SelectionSync mounted"
affects: [02-14, phase-03-chat, e2e-watchlist]

actuals:
  tokens: 5285
  tasks: 2
  commits: 4
plan_head_before: 591f7af64d52bc7fb79b37aaf50329917ba10fde
plan_head_after: 8d2d1b0619a498e36e4e87ea3e1f800bc44598d0

tech-stack:
  added: []
  patterns:
    - "Programmatic selection moves happen in the action, before the refetch that triggers SelectionSync's reconcile"
    - "Selectable rows: a plain container with a pointer click handler plus a real <button aria-pressed> whose click stops propagation (same as PositionsTable)"

key-files:
  created: []
  modified:
    - frontend/lib/account/actions.ts
    - frontend/lib/account/actions.test.ts
    - frontend/features/watchlist/WatchlistPanel.tsx
    - frontend/features/watchlist/WatchlistRow.tsx
    - frontend/features/watchlist/WatchlistPanel.test.tsx
    - frontend/features/Workstation.test.tsx

key-decisions:
  - "The selection hand-off lives in removeTicker, between the DELETE and refreshWatchlist(), so the reconcile on the refetch already sees a watched selection"
  - "The hand-off target is computed before the DELETE from the order the user was looking at; it is applied only if the removed ticker is still selected, so a mid-flight user selection wins"
  - "The select button holds only the ticker, since FlashPrice renders a div skeleton that a button may not contain; pointer users keep the whole-row target through the container's click"

patterns-established:
  - "Action-level selection hand-off: compute before the mutation, apply after it succeeds and before the refetch"
  - "No nested interactive controls in list rows: the row is a container, selection and removal are sibling native buttons"

requirements-completed: [MKT-01, MKT-03, MKT-04, UI-07]

coverage:
  - id: D1
    description: "With the full Workstation mounted, removing the selected NVDA row selects MSFT (the row that took its place), and the main chart follows"
    requirement: MKT-04
    verification:
      - kind: integration
        ref: "frontend/features/Workstation.test.tsx#selects the row that took its place when the selected row is removed"
        status: pass
    human_judgment: false
  - id: D2
    description: "removeTicker moves the selection before GET /api/watchlist is requested; keeps a mid-flight user selection; 404 hands over and refetches; 500 changes nothing and refetches nothing; unselected removal keeps the selection; last-row removal selects the new first row; selectSeq never bumps"
    requirement: MKT-04
    verification:
      - kind: unit
        ref: "frontend/lib/account/actions.test.ts#removeTicker > selection hand-off (6 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Watchlist row has no button role or tab stop; selection is a real button with aria-pressed, operable by click, Enter and Space; one selection per click; no control is nested inside another"
    requirement: UI-07
    verification:
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#selects with a real button by click, Enter or Space"
        status: pass
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#keeps exactly one selection per click"
        status: pass
      - kind: unit
        ref: "frontend/features/watchlist/WatchlistPanel.test.tsx#nests no interactive control inside another"
        status: pass
    human_judgment: false
  - id: D4
    description: "Row contract unchanged: remove never selects, ticker title and truncation classes, prices, flashes, highlight and render isolation"
    requirement: MKT-01
    verification:
      - kind: unit
        ref: "npm --prefix frontend test (363 passed, 1 skipped)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Screen-reader announcement of the new select and remove buttons, and the focus ring placement on the select button"
    verification: []
    human_judgment: true
    rationale: "jsdom tests assert DOM semantics only; actual assistive-tech output and the visual focus ring need a human or an axe run in the browser"

duration: 4min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 12: Watchlist Selection Hand-off and Row Semantics Summary

**removeTicker now moves the selection to the row that took the removed row's place before the watchlist refetch, and each watchlist row exposes selection through a real `<button aria-pressed>` with the remove button as its sibling**

## Performance

- **Duration:** about 4 min
- **Started:** 2026-12-15T21:56:27Z
- **Completed:** 2026-12-15T22:00:30Z
- **Tasks:** 2
- **Files modified:** 6

## Accomplishments

- WR-01 closed: with `SelectionSync` mounted, removing the selected NVDA from AAPL, NVDA, MSFT selects MSFT. Before the fix it selected AAPL.
- The hand-off is in `removeTicker`. The target is computed with `selectionAfterRemoval` before the DELETE. After a successful or 404 DELETE, the selection moves only if the removed ticker is still selected, and then the watchlist is refetched. A failed DELETE changes nothing and refetches nothing. `selectSeq` is never bumped, so the trade bar is not prefilled.
- `WatchlistPanel.onRemove` now handles only the in-flight state and the error message.
- WR-05 closed: the row `div` no longer has a button role, a tab stop, `aria-pressed` or a key handler. The ticker is a `<button type="button" aria-pressed data-testid="watchlist-select-TICKER">` whose click stops propagation, and the remove `IconButton` is its sibling.

## Task Commits

1. **Task 1 (tracer): removal hand-off with the full Workstation**
   - `ee912b7` test(02-12): add failing tests for the removal selection hand-off (RED)
   - `42d7522` fix(02-12): hand the selection over in removeTicker before the watchlist refetch (GREEN)
2. **Task 2: watchlist row without nested interactive controls**
   - `b5b1f91` test(02-12): add failing tests for a watchlist row without nested controls (RED)
   - `8d2d1b0` fix(02-12): give watchlist rows a real select button and a sibling remove button (GREEN)

No REFACTOR commits were needed.

## TDD Evidence

- **Task 1 RED** (`npx vitest run features/Workstation.test.tsx lib/account --reporter=tap-flat`, exit 1, 4 of 35 failed). The classifier returned `RED_EVIDENCE_OK` for both targets:
  - Workstation "selects the row that took its place…": expected MSFT, got AAPL. This is the WR-01 defect: `SelectionSync` reconciled to the first row.
  - actions "moves the selection … before the watchlist refetch": expected MSFT at request time, got NVDA.
  - Semantic assessment: both targets ran and failed on the planned assertion, with no load or setup errors. The 404 and last-row tests also failed. The in-flight, 500 and unselected tests passed at HEAD, as expected, because the old `removeTicker` never touched the selection.
- **Task 1 GREEN:** 54 of 54 passed in the task verify command.
- **Task 2 RED** (`NO_COLOR=1 npx vitest run features/watchlist --reporter=junit`, exit 1, 3 of 21 failed). The classifier returned `RED_EVIDENCE_OK`:
  - "nests no interactive control inside another" failed because the remove button's closest interactive ancestor was `<div role="button">`.
  - "selects with a real button…" failed because the row had `role`.
  - "keeps exactly one selection per click" failed because there was no `watchlist-select-NVDA`.
  - Semantic assessment: every failure is the planned WR-05 behavior.
- **Task 2 GREEN:** 56 of 56 passed in the task verify command. The full gate passed.

## Verification

- `npm --prefix frontend test -- features/watchlist features/Workstation.test.tsx lib/account`: 4 files, 56 passed.
- `npm --prefix frontend run lint`: exit 0. `npm --prefix frontend run typecheck`: exit 0.
- `npm --prefix frontend test`: 29 files passed and 1 skipped; 363 tests passed and 1 skipped. That is the 354 baseline plus 9 new tests.
- Acceptance greps:
  - `moveSelection(next)` = 1, `selectionAfterRemoval(` = 1 in actions.ts.
  - `took its place` = 1 in Workstation.test.tsx.
  - `role="button"` = 0, `onKeyDown` = 0, `watchlist-select-` = 1, `stopPropagation` = 2 in WatchlistRow.tsx.

## Files Created/Modified

- `frontend/lib/account/actions.ts`: `removeTicker` computes and applies the selection hand-off before the refetch. Updated the header and doc comment.
- `frontend/lib/account/actions.test.ts`: added 6 selection hand-off tests to the removeTicker block.
- `frontend/features/watchlist/WatchlistPanel.tsx`: `onRemove` simplified, and the unused selection imports were removed.
- `frontend/features/watchlist/WatchlistRow.tsx`: the row is now a plain container with a select button and a sibling remove button.
- `frontend/features/watchlist/WatchlistPanel.test.tsx`: rewrote the selection test and added the one-selection-per-click and no-nesting tests. Added a `select(t)` helper.
- `frontend/features/Workstation.test.tsx`: added the Workstation-level regression for the removal hand-off.

## Decisions Made

- I followed the plan. Of the two fixes the review offered for the hand-off, the plan chose the one in `removeTicker` before the refetch. It keeps the reconcile untouched and holds for any caller of `removeTicker`.
- The select button holds only the ticker, as the plan's flagged assumption says. A `div` skeleton cannot go inside a button, and a ticker-only accessible name stays stable while prices tick.

## Deviations from Plan

None in the shipped code. One process note: the first Task 2 RED evidence record was rejected as `INVALID_RED (invalid_record)`. Vitest's `tap-flat` reporter writes multi-line assertion messages and DOM dumps without indenting them, so the TAP was malformed. I re-ran the same RED commit with no production edits, using the JUnit reporter. That run returned `RED_EVIDENCE_OK` before any GREEN edit. The RED commit `b5b1f91` was made before the classifier result was read, but its content is exactly what the valid JUnit run classified.

## Issues Encountered

None in the code. The parallel plans 02-11 and 02-13 did not affect this worktree's runs: lint, typecheck and the full suite all passed here.

## Known Stubs

None.

## Next Phase Readiness

- Plan 02-14 owns the UI-SPEC amendment for the new row semantics. The "Watchlist panel" section still says `role="button"` on the whole row. It also owns the static export rebuild.
- A Phase 3 AI removal still falls back to `SelectionSync`'s first-row reconcile unless it calls the same hand-off rule. This is a flagged assumption in the plan.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED
