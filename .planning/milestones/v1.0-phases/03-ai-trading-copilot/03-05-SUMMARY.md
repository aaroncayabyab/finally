---
phase: 03-ai-trading-copilot
plan: 05
subsystem: ui
tags: [react, zustand, chat, vitest, tdd, abortsignal, intl]

requires:
  - phase: 03-ai-trading-copilot
    provides: "Plan 03-02 tracer chat store (chatStore, loadChatHistory, sendChat, generation), chat types, getChat/postChat(message, signal?)"
  - phase: 02-trading-workstation
    provides: "accountStore.loadAll, resetAccount, apiFetch/ApiError/NETWORK_ERROR, mockApi, format.ts cached Intl formatters"
provides:
  - "CHAT_TIMEOUT_MS (45 000) and TIMEOUT_COPY"
  - "ChatState.now, the clock captured by store actions, and the useChatNow() hook"
  - "retryChat(id), which replaces a failed retryable message with one new pending send"
  - "clearChat(), which bumps the generation, empties items, clears pending, sets history ready and keeps unavailable"
  - "Network-error and timeout reconcile against GET /api/chat and loadAll"
  - "A 503 latch that blocks every later send until reload"
  - "formatChatTime(iso, now): '14:32' today, 'Dec 14, 09:05' earlier, '—' unparseable"
  - "resetAccount() calls clearChat() after postReset() succeeds"
affects: [03-06, 03-07, 03-08, 03-09, phase-04-e2e]

actuals:
  tokens: 8197
  tasks: 1
  commits: 2
plan_head_before: 4e6aafb232819bd9336dbf511400a3a0a1b513f3
plan_head_after: ac9b3c8284a0d37cd7b9a13089c42942a4cd88ae

tech-stack:
  added: []
  patterns:
    - "Single request slot: canSend() (not pending, history not loading, not unavailable) is checked, then submit() claims pending synchronously before its first await"
    - "Generation-scoped finally: pending is cleared only when the send's generation is still current, so a stale send never releases a newer send's slot"
    - "Reconcile before failing: when a request gets no HTTP response, the store re-reads the server before it offers Retry"
    - "Store-owned clock: actions record Date.now() in state.now, and render code passes it to formatChatTime"

key-files:
  created:
    - frontend/lib/chat/chatStore.test.ts
  modified:
    - frontend/lib/chat/chatStore.ts
    - frontend/lib/account/actions.ts
    - frontend/lib/account/actions.test.ts
    - frontend/lib/format.ts
    - frontend/lib/format.test.ts

key-decisions:
  - "pending is released in a finally guarded by the generation and stays true through the reconcile read, so Send stays disabled until the outcome is known"
  - "retryChat removes the failed item in the same store update that adds the new pending echo, after the same canSend guard as sendChat, so a guarded retry never loses the failed message"
  - "Reconcile counts the turn as stored when messages[known] is a user row with the identical text and messages[known+1] is an assistant row. known is the number of sent items at send time. A failed re-read counts as not stored"
  - "A stored turn found by the reconcile replaces the conversation with the server rows, keeps other local pending or failed items below them, and sets history to ready"
  - "clearChat() runs before setPortfolio() in resetAccount, so nothing is cleared until the server confirms the reset"
  - "formatChatTime reuses the existing HH:mm axisClock formatter and adds one cached 'MMM d, HH:mm' formatter. Days are compared on the local calendar, so a different year with the same month and day still shows the date"

patterns-established:
  - "heldChat() test helper: mockApi for every route except POST /api/chat, whose requests are held until the test replies or drops them. A held request rejects with its AbortSignal's reason"

requirements-completed: [CHATUI-01, CHATUI-02, CHATUI-04]

coverage:
  - id: D1
    description: "Two sends in the same tick produce one POST /api/chat and one pending message. Blank text and sends while history is loading send nothing"
    requirement: CHATUI-02
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#sends one POST and one pending message for two sends in the same tick"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#sends nothing while the history is loading"
        status: pass
    human_judgment: false
  - id: D2
    description: "A 200 marks the echo sent with the reply's created_at and appends the reply. loadAll runs only when an action executed"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#refetches the account when an action executed"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#refetches nothing when every action failed or there were none"
        status: pass
    human_judgment: false
  - id: D3
    description: "A 409, 502, 504 or 422 fails the message as retryable, with the detail verbatim and no refetch. A 503 fails it without Retry and latches unavailable, so later sends do nothing"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#send failures other than 503 (it.each 409/502/504/422)"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#blocks every later send until reload"
        status: pass
    human_judgment: false
  - id: D4
    description: "After a network error or the 45 s timeout, the store re-reads GET /api/chat and the account. A stored turn replaces the echo with no failure. Otherwise the message fails with NETWORK_ERROR or TIMEOUT_COPY"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#re-reads the conversation and the account, and keeps a turn the server stored"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#aborts the request after 45 s and fails with the timeout copy"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#keeps Send blocked until the re-read settles"
        status: pass
    human_judgment: false
  - id: D5
    description: "retryChat sends the failed text exactly once as a new pending message at the bottom. It does nothing while pending, for a 503 message, or for a sent or unknown id"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#retryChat (5 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "clearChat during a pending send drops the late reply, the late failure and an earlier history load, never releases a newer send's pending flag, and keeps the 503 latch"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#clearChat (6 tests)"
        status: pass
    human_judgment: false
  - id: D7
    description: "A failed history load sets the error state, never throws, and sending still works. A successful load keeps local pending and failed items after the loaded history"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#loadChatHistory (3 tests)"
        status: pass
    human_judgment: false
  - id: D8
    description: "resetAccount clears the chat (empty items, higher generation) only after postReset succeeds. A failed reset leaves the chat untouched"
    verification:
      - kind: unit
        ref: "frontend/lib/account/actions.test.ts#clears the chat after the reset succeeds"
        status: pass
      - kind: unit
        ref: "frontend/lib/account/actions.test.ts#leaves the chat untouched when the reset fails"
        status: pass
    human_judgment: false
  - id: D9
    description: "formatChatTime gives '14:32' for today, 'Dec 14, 09:05' for an earlier day and '—' for an unparseable time (TZ=UTC)"
    verification:
      - kind: unit
        ref: "frontend/lib/format.test.ts#formatChatTime (TZ=UTC) (5 tests)"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 05: Full Chat Store Summary

**The chat store now settles every send outcome as tested data logic: a synchronous single-request slot, a 45 s `AbortSignal.timeout` followed by a reconcile read of `GET /api/chat` and `loadAll`, a 503 latch that lasts until reload, `retryChat`, and a `clearChat` generation that drops late replies after a reset. `formatChatTime` uses a clock that the store captures, and `resetAccount` clears the chat.**

## Performance

- **Duration:** about 4 min of execution (context reading excluded)
- **Started:** 2026-12-16T01:10:16Z
- **Completed:** 2026-12-16T01:14:14Z
- **Tasks:** 1 (TDD: RED and GREEN commits)
- **Files modified:** 6

## Accomplishments

- `lib/chat/chatStore.ts`:
  - `CHAT_TIMEOUT_MS` and `TIMEOUT_COPY`
  - `ChatState.now` and `useChatNow()`
  - `retryChat(id)` and `clearChat()`
  - `canSend()`: not pending, history not loading, and chat not unavailable
  - `submit()` posts with `AbortSignal.timeout(45_000)`
  - status 0 (network error or timeout) goes through `reconcile()` before anything fails
- `lib/format.ts`: `formatChatTime(iso, now)` returns "14:32" for today, "Dec 14, 09:05" for an earlier day, and "—" when the time cannot be parsed.
- `lib/account/actions.ts`: `resetAccount()` calls `clearChat()` right after `postReset()` resolves and before `setPortfolio(result)`.
- 35 new chat store tests, 2 new reset tests and 5 new formatter tests cover every behavior bullet in the plan.

## Task Commits

1. **Task 1: Full chat store, formatChatTime, and reset clearing the chat**
   - RED: `9667a7c` (test)
   - GREEN: `ac9b3c8` (feat)
   - REFACTOR: none needed

## TDD Gate Compliance

- **RED** (`9667a7c`): the new tests failed on their planned assertions. Examples:
  - `formatChatTime` is not a function.
  - Chat items are still present after a reset.
  - A send while the history is loading posted and then hung, and the test timed out.
  - `now` is undefined.
  - `retryChat` and `clearChat` are not functions.

  Tests for the tracer behaviors that already existed (double submit, 409/502/504/422, a 503 failing the message) passed at RED. That is expected, because they pin down existing behavior and are not the targets.
  - **Machine evidence:** I captured the target `lib/account/actions.test.ts > account actions > resetAccount > chat > clears the chat after the reset succeeds` with `--reporter=tap-flat`. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`, 19 tests, 1 failure, which was the target).
  - **Semantic assessment:** the target ran and failed on its planned assertion (`items.length` was 1, expected 0), because `resetAccount` did not call `clearChat` yet. There was no load, syntax or fixture fault.
- **GREEN** (`ac9b3c8`): all 98 tests in `lib/chat`, `lib/account` and `lib/format.test.ts` pass.
- **REFACTOR:** no commit, since nothing needed cleanup.

## Files Created/Modified

- `frontend/lib/chat/chatStore.ts`: the full store (guards, reconcile, retry, clear, clock, timeout)
- `frontend/lib/chat/chatStore.test.ts` (new): the `heldChat()` helper and 35 store tests
- `frontend/lib/account/actions.ts`: reset clears the chat
- `frontend/lib/account/actions.test.ts`: tests that a successful reset clears the chat and a failed one does not
- `frontend/lib/format.ts`: `formatChatTime` plus one cached `Intl.DateTimeFormat` with `hourCycle: "h23"`
- `frontend/lib/format.test.ts`: tests for today, an earlier day, local midnight, a different year and an unparseable time

## Decisions Made

- `pending` stays true while the reconcile read runs, so Send stays disabled until the store knows whether the server stored the turn. A test checks this by attempting a send from inside the `GET /api/chat` handler.
- `pending` is cleared in a `finally` only when the generation still matches. A test checks that a stale reply after `clearChat` does not release the pending flag of a newer send.
- `retryChat` checks `canSend` before it removes anything. It then swaps the failed item for the new echo in a single store update, so a retry that is blocked or doubled never drops the failed message or sends twice.
- If the reconcile's own `GET /api/chat` fails, the turn counts as not stored, and the message fails with the network or timeout copy and offers Retry.

## Deviations from Plan

None. The plan was executed as written. One adjustment was made to the tests only: the target reset test asserts `items.length` (0) before `toEqual([])`. Vitest's `tap-flat` reporter writes a multi-line `actual` diff without indentation, and the RED evidence classifier rejects that as malformed TAP. A one-line first assertion makes the report parse. The behavior being checked is the same.

## Issues Encountered

- See the deviation note above: on its first run, the TAP reporter output for a multi-line diff was rejected as `invalid_record`. A single-line assertion fixed it.

## Known Stubs

None. This plan adds data logic only. The components that render `now`, Retry and the unavailable state come in plan 03-06.

## Threat Mitigations

- **T-03-19 (double execution):**
  - A synchronous `canSend` and `pending` claim runs before the first await.
  - `retryChat` is a no-op while pending.
  - Two sends in the same tick produce one POST, and two retries in the same tick send once.
  - A timed-out turn is reconciled against `GET /api/chat` before Retry is offered.
- **T-03-20 (stale state):** `clearChat` bumps the generation, and late replies, failures and history loads are dropped. All of this is tested.
- **T-03-21 (hung request):** `AbortSignal.timeout(45_000)` on `postChat` is followed by a reconcile, so Send cannot stay disabled forever.
- **No raw HTML:** server text stays plain strings. There is no raw-HTML API in `lib/chat`.

## Verification

- `npm --prefix frontend test -- lib/chat lib/account lib/format.test.ts`: 4 files, 98 tests passed
- `npm --prefix frontend test`: 33 files passed and 1 skipped (the pre-existing `perf.spike.test.tsx`); 472 tests passed and 1 skipped
- `npm --prefix frontend run lint` and `npm --prefix frontend run typecheck`: clean
- Acceptance greps:
  - `export function clearChat` in `chatStore.ts`: 1
  - `AbortSignal.timeout` in `chatStore.ts`: 1
  - `clearChat` in `actions.ts`: 3
  - `export function formatChatTime` in `format.ts`: 1

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 03-06 can import `retryChat`, `clearChat`, `useChatNow`, `CHAT_TIMEOUT_MS`, `TIMEOUT_COPY` and `formatChatTime` by the exact names in the plan's interfaces block.
- `ChatPanel.tsx` (plan 03-02) still calls `sendChat` unchanged. The new guards (history loading, unavailable) match the UI-SPEC's disabled-Send rules.
- **Open edge case:** if the history load failed and the user then sends, `known` counts only that session's rows. A network failure at that point would be reported as not stored even if the server stored the turn, and the user would see the network copy with Retry. This follows the plan's stated reconcile rule; with `history: "error"` the store cannot know the server's row count.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED

- FOUND: frontend/lib/chat/chatStore.ts, frontend/lib/chat/chatStore.test.ts, frontend/lib/format.ts, frontend/lib/account/actions.ts
- FOUND: commits 9667a7c and ac9b3c8 are ancestors of HEAD
- Acceptance criteria re-run: all four greps meet their thresholds; the plan-level verification command exits 0
