---
phase: 02-trading-workstation-ui
plan: 10
subsystem: ui
tags: [react, nextjs, recharts, zustand, vitest, profiler, accessibility]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-02 Dialog/Button/Toaster primitives; 02-03 resetAccount and the accountStore setPortfolio supersede rule; 02-04 security headers; 02-05..02-09 every panel, the Header (02-07), MainChart and PnlChart (02-08), the Heatmap (02-09) and lib/chartTiming.ts"
provides:
  - "features/reset/ResetDialog.tsx: confirmed account reset with in-flight lock, inline failure and success toast"
  - "Header Reset account button (reset-button) after the status pill"
  - "features/perf.spike.test.tsx: opt-in (FINALLY_PERF=1) React Profiler harness at 2 Hz with 600 points"
  - "lib/chartTiming.ts cadences confirmed by measurement, medians recorded beside them"
  - "features/resilience.test.tsx and features/conformance.test.tsx: phase-wide integration proof"
affects: [phase-03-chat (reset must also clear chat; chat actions use the same refreshes), E2E reset and SSE-resilience scenarios]

actuals:
  tokens: 13570      # chars/4 over the added lines of the 7 changed files (54,290 chars)
  tasks: 3
  commits: 3
plan_head_before: 1b4fea963342902ac905f75285f9935ffbd3baca
plan_head_after: 6cd79d625ef48f5a9b70f8b9a097e366c54ee23b

tech-stack:
  added: []
  patterns:
    - "Synchronous ref guard plus Button loading for one-request-per-confirm destructive actions"
    - "Opt-in perf harness: describe.skipIf(!process.env.FINALLY_PERF), Profiler per panel, fake timers, clientWidth/clientHeight getters for Recharts responsive and a sized ResizeObserver for the treemap"
    - "Workstation-level integration tests drive mockApi with closure-backed routes (server state flips after reset) and a fetch wrapper that holds delivery of a chosen route"

key-files:
  created:
    - frontend/features/reset/ResetDialog.tsx
    - frontend/features/reset/ResetDialog.test.tsx
    - frontend/features/perf.spike.test.tsx
    - frontend/features/resilience.test.tsx
    - frontend/features/conformance.test.tsx
  modified:
    - frontend/features/header/Header.tsx
    - frontend/lib/chartTiming.ts

key-decisions:
  - "ResetDialog renders outside the header's banner landmark (Header returns a fragment), so the banner holds only the header content and its existing tests are unaffected"
  - "Chart cadences kept as planned (MAIN_CHART_THROTTLE_MS 500, HEAT_COLOR_MS 1000, TREEMAP_RELAYOUT_MS 5000): jsdom medians were main chart 1.1 ms per commit (4.6 ms per tick), heatmap 0.54 ms per working tick, relayout max 3.4 ms, about 0.10 ms per watchlist row, all inside the RESEARCH A5 budget"
  - "The spike reports per-commit and per-tick (sum of a tick's commits) costs; per-tick is the figure that matters because Recharts 3 commits several times per data change"
  - "A failed reset clears its error when the dialog is dismissed, so reopening starts clean; dismissal is ignored while a reset is in flight"

patterns-established:
  - "Destructive confirm: initialFocusRef on the safe button, Dialog busy blocks Esc, error inline with role alert above the footer"

requirements-completed: [UI-05, UI-06, UI-07, UI-09, PFUI-01]

coverage:
  - id: D1
    description: "Account reset only through the explicit confirm: Esc and Keep my account send nothing, a double click sends one POST, Resetting… locks both buttons and Esc, failure stays open with the inline alert, success closes, toasts and returns focus"
    requirement: UI-06
    verification:
      - kind: integration
        ref: "frontend/features/reset/ResetDialog.test.tsx (7 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "After a reset every panel shows the fresh state (header $10,000.00 / $0.00 / 0.00%, No positions yet, Nothing to map yet, History builds every minute., default watchlist order, selection moved to AAPL), price series kept, and a stale portfolio refetch cannot overwrite it"
    requirement: UI-06
    verification:
      - kind: integration
        ref: "frontend/features/reset/ResetDialog.test.tsx#closes, toasts and leaves every panel fresh after a successful reset"
        status: pass
      - kind: integration
        ref: "frontend/features/reset/ResetDialog.test.tsx#keeps the reset portfolio when an older portfolio refetch lands after it"
        status: pass
    human_judgment: false
  - id: D3
    description: "Chart cadences set from a recorded profiler measurement at 2 Hz with 600 points, medians written beside the constants"
    requirement: PFUI-01
    verification:
      - kind: other
        ref: "FINALLY_PERF=1 npm --prefix frontend test -- features/perf.spike.test.tsx"
        status: pass
    human_judgment: true
    rationale: "jsdom has no paint or layout; the real-browser React DevTools profile (plan Task 2 human-check) confirms the budget"
  - id: D4
    description: "Stream failure and recovery: Connecting… with skeletons, Reconnecting… / Offline · retrying with dimmed prices and paused flashes, reconnect after 1 s without remount or refetch, no reconnect-snapshot flash, backoff reset after open, trading enabled"
    requirement: UI-05
    verification:
      - kind: integration
        ref: "frontend/features/resilience.test.tsx (3 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Every panel's loading, error (with Retry recovery) and empty state; in-flight labels on Buy, Add ticker and Reset confirm; live regions limited to the pill, toasts and inline errors; selection sync from positions and heatmap"
    requirement: UI-07
    verification:
      - kind: integration
        ref: "frontend/features/conformance.test.tsx (6 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Reduced motion (no transitions, pulses or shimmer; flashes keep their color for 500 ms), fixed pill width at 768 and 1280 px, real backend stop/start recovery and the full reset flow in the built app"
    requirement: UI-09
    verification: []
    human_judgment: true
    rationale: "Server restarts, the reduced-motion media query and real layout widths cannot be exercised in jsdom or in the agent sandbox (plan Task 3 human-check)"

duration: 12min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 10: Reset, Performance Spike and Phase Conformance Summary

**A header Reset account button with a confirm-only dialog (one POST per confirm, in-flight lock, inline failure, success toast, every panel fresh afterwards), a FINALLY_PERF profiler harness whose measurements kept the planned chart cadences, and Workstation-level tests proving stream recovery without reload and every panel state, live region and selection path.**

## Performance

- **Duration:** about 12 min
- **Started:** 2026-12-15T20:19:30Z
- **Completed:** 2026-12-15T20:31:31Z
- **Tasks:** 3
- **Files modified:** 7 (5 created, 2 modified)

## Accomplishments

- `ResetDialog` uses the `Dialog` primitive with the UI-SPEC title, body and buttons. Focus starts on "Keep my account". Confirm is guarded by a synchronous ref, so a same-frame double click still sends one request. While it is in flight the confirm reads "Resetting…" with a spinner, both buttons are disabled and Esc is ignored. A failure keeps the dialog open with "Reset failed. Your account was not changed. Try again." (`role="alert"`). Success closes the dialog, shows "Account reset to $10,000" and returns focus to the trigger. The supersede rule from 02-03 (`setPortfolio`) means a refetch started before the reset cannot overwrite it.
- The header gets a `ghost` "Reset account" button (`RotateCcw`, down-colored hover border) 16 px after the status pill. Nothing else in the header changed, and all 7 Header tests still pass.
- The perf spike renders MainChart, Heatmap and WatchlistPanel in separate Profilers and pushes 600 events at 500 ms. It checks that the chart drew 599 points and the heatmap 5 tiles before reporting. Results from three runs (each within 0.1 ms):

| Profiler | Per commit (median / p95) | Per tick (median / p95) | Budget | Decision |
|---|---|---|---|---|
| Main chart | 1.1 / 3.5 ms | 4.6 / 8.7 ms | median < 8 ms | `MAIN_CHART_THROTTLE_MS` stays 500 |
| Heatmap | 0.04 / 1.5 ms | 0.54 / 1.8 ms (ticks with work) | median < 8 ms | `HEAT_COLOR_MS` stays 1000 |
| Heatmap relayout | | median 0.87 ms, max 3.4 ms | < 16 ms | `TREEMAP_RELAYOUT_MS` stays 5000 |
| Watchlist | 1.04 ms for 10 rows | about 0.10 ms per row | row < 1 ms | no change |

- `resilience.test.tsx` and `conformance.test.tsx` run the whole Workstation with `mockApi` and `FakeEventSource`. No component needed a fix, so the test files are the only changes in Task 3.

## Task Commits

1. **Task 1: Confirmed account reset from the header** - `6745123` (feat)
2. **Task 2: Recharts performance spike and tuned chart cadences** - `096ddd0` (perf)
3. **Task 3: Phase conformance** - `6cd79d6` (test)

## Files Created/Modified

- `frontend/features/reset/ResetDialog.tsx`: the confirm dialog
- `frontend/features/reset/ResetDialog.test.tsx`: 7 Workstation-level tests (dismissals send nothing, double click, lock, success, stale refetch, failure and reopen)
- `frontend/features/header/Header.tsx`: Reset button and dialog mount
- `frontend/features/perf.spike.test.tsx`: opt-in profiler harness
- `frontend/lib/chartTiming.ts`: measured medians, date and decision above the constants
- `frontend/features/resilience.test.tsx`: 3 tests
- `frontend/features/conformance.test.tsx`: 6 tests

## Verification

- `npm --prefix frontend test -- features/reset`: 7 passed
- `FINALLY_PERF=1 npm --prefix frontend test -- features/perf.spike.test.tsx`: 1 passed; medians printed (run with `--silent=false` to see the console output in Vitest 5)
- `npm --prefix frontend test -- features/resilience.test.tsx features/conformance.test.tsx`: 9 passed
- `npm --prefix frontend test`: 29 files passed, 1 skipped (the spike); 354 tests passed, 1 skipped
- `npm --prefix frontend run lint` (whole project): clean; `npm --prefix frontend run typecheck`: clean
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build`: success, `frontend/out/index.html` exists (run outside the sandbox, which blocks the port `next build` binds)
- Backend: `pytest -q tests` 318 passed; `ruff check` and `ruff format --check` clean
- Raw-HTML gate (`dangerouslySetInnerHTML` over app, components, features, lib, hooks): absent. Public-env gate (`NEXT_PUBLIC_`, including next.config.ts): absent
- Acceptance greps: "Reset your account?" 1, "Resetting…" 1, reset-button 1, skipIf 1, median 7, "Offline · retrying" 4, aria-live 2
- Mutation checks: removing the ResetDialog ref guard fails the double-click test; removing FlashPrice's epoch check fails the no-reconnect-flash assertion

## Decisions Made

See `key-decisions` in the frontmatter.

## Deviations from Plan

None. The plan ran as written. Two small additions:

- The spike also reports per-tick cost (the sum of a tick's commits) and asserts that the chart and treemap really drew their data. Without that check a zero-size chart would have produced flattering numbers.
- `ResetDialog` is mounted beside the `<header>` element, not inside it. The plan said "change nothing else in the header", so this keeps the banner landmark unchanged.

## Issues Encountered

- Vitest 5 hides `console.info` from passing tests by default, so the spike's numbers need `--silent=false`. This is noted in the Verification section.
- Recharts 3's `responsive` measures `clientWidth`/`clientHeight`, not the ResizeObserver entry. The spike stubs those getters for the run and restores them afterwards.

## Known Stubs

None.

## End-of-Phase Human Checks (for the verifier)

1. Built app at http://127.0.0.1:8000: stop the backend for 20 s, then start it again. The pill should go to Reconnecting… or Offline · retrying with prices dimmed, then return to Live without a reload and without every price flashing at once.
2. DevTools Rendering, prefers-reduced-motion: reduce. There should be no transitions, pulses or shimmer, and flashes should still show green or red for about 500 ms with no fade.
3. Header at 768 px and 1280 px while the pill cycles through its states. The pill width should never change and nothing should shift.
4. Buy a share, then Reset account and confirm. Expect $10,000.00 total and cash, no positions, an empty heatmap, the default watchlist and the toast "Account reset to $10,000".
5. React DevTools Profiler after 5 minutes of streaming, with 5 positions. MainChart median should be under 8 ms, a watchlist row under 1 ms, no treemap relayout on ordinary ticks and no stutter in the flashes.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Phase 2 is complete and ready for verification and the human checks above.
- Phase 3 must make reset also clear the chat panel (UI-SPEC "Reset dialog": "Phase 3 also clears chat").

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 5 source and test files and this SUMMARY exist on disk; task commits 6745123, 096ddd0 and 6cd79d6 are ancestors of HEAD. Plan verification re-run: full Vitest suite, whole-project lint, typecheck, static build, backend pytest and ruff all green; every acceptance grep passes.
