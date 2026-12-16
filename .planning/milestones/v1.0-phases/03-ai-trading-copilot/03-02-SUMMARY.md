---
phase: 03-ai-trading-copilot
plan: 02
subsystem: ui
tags: [react, zustand, nextjs, chat, vitest, tracer]

requires:
  - phase: 02-trading-workstation
    provides: Workstation shell with the reserved chat slot, accountStore.loadAll, apiFetch/ApiError, Panel and Button primitives, mockApi test harness
provides:
  - Chat wire types (ActionStatus, TradeAction, WatchlistAction, ChatActions, ChatMessage)
  - getChat and postChat endpoints
  - Vanilla Zustand chat store (chatStore, loadChatHistory, sendChat, hooks, _resetChatForTests)
  - ChatPanel mounted in the workstation chat slot with the chat-* test hooks
affects: [03-05, 03-06, 03-07, 03-08, 03-09, phase-04-e2e]

actuals:
  tokens: 9076
  tasks: 1
  commits: 1
plan_head_before: 04c642b01145dc8f456bc49c2f5d6fc4bd8d7eb6
plan_head_after: e15c86654a78a496b9e64eb7bf243dd586e67198

tech-stack:
  added: []
  patterns:
    - "Chat store as a vanilla Zustand store with module-level actions and a generation counter that drops stale responses"
    - "Synchronous single-flight guard: sendChat claims pending before its first await"

key-files:
  created:
    - frontend/lib/chat/chatStore.ts
    - frontend/features/chat/ChatPanel.tsx
    - frontend/features/chat/ChatPanel.test.tsx
  modified:
    - frontend/lib/api/types.ts
    - frontend/lib/api/endpoints.ts
    - frontend/features/Workstation.tsx
    - frontend/features/Workstation.test.tsx
    - frontend/features/conformance.test.tsx
    - frontend/features/resilience.test.tsx
    - frontend/features/reset/ResetDialog.test.tsx

key-decisions:
  - "loadChatHistory replaces sent items with the server history and keeps local pending or failed items below it, so a retry of the history load never duplicates sent turns"
  - "A 503 marks the failed message as not retryable and stores its detail in unavailable for the session; every other error is retryable"
  - "Receipt phrases already follow the 03-UI-SPEC copy (Bought 1 AAPL at $190.00, Add PYPL to watchlist ...), so plan 03-06 restyles them rather than rewording"

patterns-established:
  - "Workstation-rendering suites must route GET /api/chat and call _resetChatForTests in beforeEach"

requirements-completed: [CHATUI-01]

coverage:
  - id: D1
    description: "Typing 'buy 1 AAPL' in the workstation chat panel posts it to /api/chat, renders the user message, the assistant reply and an executed AAPL receipt, and refetches the portfolio"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#sends a typed message, renders the reply with its receipt and refetches the portfolio"
        status: pass
    human_judgment: false
  - id: D2
    description: "A reply with no actions renders no receipt block and does not refetch the account"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#renders no receipt block for a reply with no actions"
        status: pass
    human_judgment: false
  - id: D3
    description: "Message text renders as plain text with newlines kept; markup such as <b>hi</b> shows literally (T-03-03)"
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#renders history text literally, keeping newlines and creating no markup"
        status: pass
    human_judgment: false
  - id: D4
    description: "Send is disabled for blank text and while pending; the textarea caps at 2000 characters; a second send while pending sends nothing"
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#disables Send for blank text and while a reply is pending, and never sends twice"
        status: pass
    human_judgment: false
  - id: D5
    description: "Existing Workstation, conformance, resilience and reset suites stay green with the panel mounted; chat-log is the only new live region"
    verification:
      - kind: unit
        ref: "npm --prefix frontend test (30 files, 397 passed, 1 pre-existing skip)"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 02: Frontend Chat Tracer Summary

**A chat panel in the workstation's chat slot sends "buy 1 AAPL" through a vanilla Zustand chat store to `POST /api/chat`, renders the reply with an executed AAPL receipt, refetches the account, and restores the conversation from `GET /api/chat` on mount.**

## Performance

- **Duration:** about 4 min of execution (context reading excluded)
- **Started:** 2026-12-16T00:59:15Z
- **Completed:** 2026-12-16T01:02:52Z
- **Tasks:** 1 (tracer)
- **Files modified:** 10

## Accomplishments

- Chat types and `getChat` / `postChat` endpoints that match the PLAN.md §8 wire contract shared with plan 03-01
- `lib/chat/chatStore.ts`: history load that never throws, `sendChat` with a synchronous single-flight guard, `loadAll()` after any executed action, 503 `unavailable` flag, and a generation counter that drops stale responses
- `features/chat/ChatPanel.tsx`: a polite `role="log"` conversation that is always mounted, plain-text messages with `whitespace-pre-wrap`, one receipt per action (watchlist first, then trades) with `data-kind`, `data-status` and `data-ticker`, a loading row, inline `chat-error` alerts, and a composer with `maxLength={2000}`
- The panel is mounted in the `chat-slot` aside, and the history loads in its own effect so a chat failure never holds back the other panels
- Four existing Workstation-rendering suites route `GET /api/chat`; `chat-log` was added to the conformance live-region set

## Task Commits

1. **Task 1: Frontend tracer, mock "buy 1 AAPL"** - `e15c866` (feat)

## Files Created/Modified

- `frontend/lib/api/types.ts` - chat wire types
- `frontend/lib/api/endpoints.ts` - `getChat`, `postChat(message, signal?)`
- `frontend/lib/chat/chatStore.ts` - chat store, actions and narrow-selector hooks
- `frontend/features/chat/ChatPanel.tsx` - basic chat panel (log, receipts, composer)
- `frontend/features/chat/ChatPanel.test.tsx` - the frontend tracer plus three edge cases
- `frontend/features/Workstation.tsx` - mounts `ChatPanel` and calls `loadChatHistory()` on mount
- `frontend/features/Workstation.test.tsx` - chat route, exact call list includes `GET /api/chat`, and the slot test now asserts `chat-panel`
- `frontend/features/conformance.test.tsx`, `resilience.test.tsx`, `reset/ResetDialog.test.tsx` - chat route and chat store reset

## Decisions Made

- History load keeps local pending and failed items below the server history and drops local sent items, since the server already stores them.
- A 503 failure is not retryable and sets `unavailable`. Every other `ApiError` (and any non-API error, shown as `NETWORK_ERROR`) is retryable.
- Below `lg` the chat aside is a 480 px block at the end of the column. From `lg` up it fills the grid row, with a 360 px panel and 16 px left padding. Plan 03-07 replaces this with the docked panel, rail and drawer.
- Every touched suite calls `_resetChatForTests()` in `beforeEach`, so chat state never leaks between tests.

## Deviations from Plan

None. The plan was executed as written. The only refinement was the `_resetChatForTests()` calls in the four existing suites' `beforeEach`, which keep the shared store isolated per test. That is test hygiene inside the declared files, with no change in scope.

## Issues Encountered

- `next build` failed inside the command sandbox because Turbopack's CSS worker binds a local port ("Operation not permitted"). Re-run outside the sandbox, the build succeeds and `frontend/out/index.html` exists. This was an environment restriction, not a code problem.

## Known Stubs

None. The panel is the tracer's basic form by design. Plan 03-06 adds the empty, history-error and unavailable states, Retry, timestamps, auto-scroll and Enter-to-send, and plan 03-07 adds the docked, rail and drawer layout. Every rendered value comes from live store data.

## Verification

- `npm --prefix frontend test -- features/chat features/Workstation.test.tsx features/conformance.test.tsx features/resilience.test.tsx features/reset/ResetDialog.test.tsx`: 5 files, 27 tests passed
- `npm --prefix frontend test`: 30 files passed and 1 skipped (the pre-existing `perf.spike.test.tsx`); 397 tests passed
- `npm --prefix frontend run lint` and `npm --prefix frontend run typecheck`: clean
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html`: passes (outside the sandbox)
- Acceptance greps: `getChat` 1, `GET /api/chat` in conformance 1, `role="log"` 1, `maxLength={2000}` 1, `loadChatHistory(` 1. No raw-HTML injection prop in `features/chat` or `lib/chat`.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plans 03-05 to 03-08 can import the exact names from the interfaces block (types, endpoints, store, hooks and `ChatPanel({ headerAction })`).
- The real browser-to-backend path meets plan 03-01 at `/api/chat`. It is exercised by plan 03-09's walkthrough and Phase 4's Playwright suite.

## Self-Check: PASSED

- FOUND: frontend/lib/chat/chatStore.ts, frontend/features/chat/ChatPanel.tsx, frontend/features/chat/ChatPanel.test.tsx
- FOUND: commit e15c866 is an ancestor of HEAD
