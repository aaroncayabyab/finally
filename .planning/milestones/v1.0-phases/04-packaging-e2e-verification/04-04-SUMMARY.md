---
phase: 04-packaging-e2e-verification
plan: 04
subsystem: testing
tags: [playwright, e2e, sse, docker, chat, mock-llm]

requires:
  - phase: 04-packaging-e2e-verification (04-03)
    provides: "Playwright harness with finally-e2e (8001, LLM_MOCK=true) and finally-e2e-nokey (8002), helpers in test/support/helpers.ts"
provides:
  - "Seven spec files covering every PLAN.md §12 E2E scenario beyond fresh start"
  - "No-key project spec proving PKG-05 (503 chat, rest of the app works)"
  - "SSE resilience specs: held-route drop and a real docker restart of finally-e2e"
affects: [04-05]

actuals:
  tokens: 7439
  tasks: 3
  commits: 3
plan_head_before: 70a5e150b4132c8bfe3e09d9458ed546e8c18396
plan_head_after: 7e6e94850dc7b15c2434d75a2bd4569f47c90264

tech-stack:
  added: []
  patterns:
    - "Cash checked against the server's trade or portfolio response, never two reads of moving DOM values"
    - "Live paired DOM values (heatmap sign and fill) read in one page.evaluate; every read's violations recorded so a passing poll cannot hide an earlier mismatch"
    - "Pending requests held with page.route on a promise (chat POST, SSE reconnect) to assert in-between UI states without sleeps"

key-files:
  created:
    - test/e2e/watchlist.spec.ts
    - test/e2e/trading.spec.ts
    - test/e2e/reset.spec.ts
    - test/e2e/portfolio-viz.spec.ts
    - test/e2e/chat.spec.ts
    - test/e2e/sse.spec.ts
    - test/nokey/chat-unavailable.spec.ts
  modified: []

key-decisions:
  - "No helper was added to test/support/helpers.ts: the per-file helpers (uiTrade, exchange, readLog, expectAaplMoving) are each used by one spec only"
  - "Heatmap color rule asserted in both directions (sign up or down names its pole; a pole never contradicts the sign) with a flat sign allowed a faint tint, because the sign rounds to 2 decimals while the fill mixes from 0.0025 %"

patterns-established:
  - "Mock chat messages are exactly 'buy AAPL', 'sell AAPL', 'add PYPL', 'remove PYPL', 'hello'"
  - "A spec that restarts the container awaits waitForHealth(BASE_URL) in finally"

requirements-completed: [TEST-03, PKG-05]

coverage:
  - id: D1
    description: "Watchlist add (lowercase input, appended last, priced within 10 s), duplicate notice, invalid-symbol error, remove, and removing a held ticker keeps its position and a moving price"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/watchlist.spec.ts (5 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "UI buy lowers cash by exactly the fill (header equals the trade response's cash_balance); partial and full sells; Insufficient shares and Insufficient cash shown inline with cash unchanged"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/trading.spec.ts (4 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Reset asks for confirmation: Cancel keeps the account; Confirm restores $10,000.00, the default watchlist, no positions, an empty chat and a history of 1-2 snapshots starting at 10,000"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/reset.spec.ts (2 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Heatmap tiles sized by weight and colored by P&L sign; P&L chart has at least two points after trading"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/portfolio-viz.spec.ts (3 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Mocked chat: failed and executed trade receipts, watchlist add/remove receipts, default reply with no receipt, loading indicator with Send disabled, conversation and receipts after reload"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/chat.spec.ts (6 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Without an OpenAI key: POST /api/chat is 503 naming OPENAI_API_KEY and stores nothing; the UI shows the notice and disables Send; prices stream and a manual buy fills"
    requirement: PKG-05
    verification:
      - kind: e2e
        ref: "test/nokey/chat-unavailable.spec.ts (3 tests, nokey project)"
        status: pass
    human_judgment: false
  - id: D7
    description: "SSE reconnection: held-route drop shows reconnecting then Live with moving prices; a real docker restart of finally-e2e takes under 10 s and the pill returns to Live within 30 s"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "npm --prefix test test -- e2e/sse.spec.ts --repeat-each=3 (6/6 passed)"
        status: pass
    human_judgment: false
  - id: D8
    description: "The whole suite passes twice in a row, leaves no finally-e2e container, and the user's finally-data volume still exists"
    requirement: TEST-03
    verification:
      - kind: other
        ref: "npm --prefix test test twice (33 passed each) + docker ps filter empty + docker volume inspect finally-data -> SUITE TWICE OK; SPEC GATES OK grep"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-16
status: complete
---

# Phase 4 Plan 04: E2E Scenario Specs Summary

**Seven Playwright specs cover every PLAN.md §12 scenario on the 04-03 harness: watchlist, buy and sell checked against server cash, reset, the heatmap and P&L chart, mocked chat with inline receipts and history after reload, SSE reconnection (a held route and a real `docker restart`), and the no-key container. The full 33-test suite passed twice in a row.**

## Performance

- **Duration:** about 8 min
- **Started:** 2026-12-16T16:21:30Z
- **Completed:** 2026-12-16T16:30:00Z
- **Tasks:** 3
- **Files modified:** 7 (all new)

## Accomplishments
- `watchlist.spec.ts`: add, duplicate, invalid, remove, and remove-held (NFLX keeps its position row and a changing `current_price` from `GET /api/portfolio`).
- `trading.spec.ts`: buy 2 AAPL with `cash_balance` equal to 10000 minus 2 × fill and the header matching it exactly; a partial sell, then a full sell that removes the row and the tile; Insufficient shares and Insufficient cash shown inline with cash unchanged.
- `reset.spec.ts`: Cancel keeps the trade, the PYPL row and the chat. Confirm restores everything and leaves 1 to 2 snapshots starting at 10,000.
- `portfolio-viz.spec.ts`: the AAPL tile's area is larger than JPM's. The rule between sign and fill holds on every read until a tile turns up or down. The P&L chart shows at least 2 points.
- `chat.spec.ts`: covers all five mock rows, the loading state while a POST is held, and history with receipts after a reload.
- `chat-unavailable.spec.ts` (nokey project): the 503 detail names OPENAI_API_KEY, nothing is stored, the notice shows and Send is disabled, while prices stream and a manual buy fills.
- `sse.spec.ts`: a finite stream followed by a held reconnect shows reconnecting, and releasing it returns to Live with prices moving. A real `docker restart -t 10 finally-e2e` takes about 3 s, a MutationObserver records the drop, and the pill is Live again with prices moving.

## Task Commits

1. **Task 1: Watchlist, trading and reset scenarios**: `e994da3` (test)
2. **Task 2: Heatmap and P&L chart, mocked chat, no-key container**: `0e02dbe` (test)
3. **Task 3: SSE reconnection, then the full suite twice**: `7e6e948` (test)

## Files Created/Modified
- `test/e2e/watchlist.spec.ts`: 5 tests
- `test/e2e/trading.spec.ts`: 4 tests
- `test/e2e/reset.spec.ts`: 2 tests
- `test/e2e/portfolio-viz.spec.ts`: 3 tests
- `test/e2e/chat.spec.ts`: 6 tests
- `test/e2e/sse.spec.ts`: 2 tests
- `test/nokey/chat-unavailable.spec.ts`: 3 tests

## Decisions Made
- No new shared helper. Each local helper is used by one spec only, so `test/support/helpers.ts` is unchanged.
- The heatmap color check is two-way. See the deviation below.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The heatmap color rule as written would flake near zero P&L**
- **Found during:** Task 2
- **Issue:** The plan said a fill naming the up pole must have sign `up`. But `signOf` (frontend/lib/format.ts) judges the sign on the 2-decimal percentage, while `heatColor` (frontend/lib/portfolio/heatmap.ts) starts mixing in the pole from |pct| ≥ 0.0025 %. A P&L between 0.0025 % and 0.005 % therefore has sign `flat` with a faint up tint, which is fine in the product but would fail the literal check at random.
- **Fix:** The spec asserts that a pole never contradicts the sign (up fill never with sign down, and the reverse), that an up or down sign always names its pole, and that no fill names both poles. A `flat` sign may carry a faint tint. Every read is recorded, so a passing poll cannot hide an earlier mismatch.
- **Files modified:** test/e2e/portfolio-viz.spec.ts
- **Commit:** 0e02dbe

---

**Total deviations:** 1 auto-fixed (Rule 1). **Impact:** the check is slightly weaker for faint tints and stronger in the other direction. No change to scope.

## Issues Encountered
- As in 04-03, Docker and local ports are blocked inside the sandbox, so all Playwright runs ran with the sandbox off. `npm --prefix test ci --ignore-scripts` installed the 6 locked packages with no changes to the lock.

## Verification
- Task 1: typecheck passes; 11/11 passed. Greps: `waitForResponse` 2, `resetAccount` 2, `reset-confirm|resetConfirm` 1.
- Task 2: typecheck passes; 12/12 passed, with tests from both the `e2e` and `nokey` projects. Greps: `Insufficient shares` 2, `reload` 1, `color-heat-up` 2, `503` 4.
- Task 3: `--repeat-each=3` passed 6/6, and the real-restart test ran rather than being skipped. Two full runs passed 33 each. SUITE TWICE OK and SPEC GATES OK were printed. Greps: `restart` 5, `MutationObserver` 1, `route.continue|continue()` 1.
- User resources: only `finally-e2e` was restarted, after `assertThrowaway`. The `finally-data` volume, the `finally` container and the `finally:latest` image were never changed. Nothing was pruned and `.env` was never read.

## User Setup Required
None.

## Next Phase Readiness
- 04-05 (packaging specs) can rely on a fully green `npm --prefix test test` as its regression baseline.

---
*Phase: 04-packaging-e2e-verification*
*Completed: 2026-12-16*

## Self-Check: PASSED
