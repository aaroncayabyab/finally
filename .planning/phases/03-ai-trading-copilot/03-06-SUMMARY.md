---
phase: 03-ai-trading-copilot
plan: 06
subsystem: ui
tags: [react, zustand, chat, vitest, tdd, lucide-react, tailwind]

requires:
  - phase: 03-ai-trading-copilot
    provides: "Plan 03-02 tracer ChatPanel and chat types; plan 03-05 full chat store (retryChat, clearChat, useChatNow, canSend guard, 503 latch) and formatChatTime"
  - phase: 02-trading-workstation
    provides: "Panel, PanelState, Button, Skeleton primitives, formatQty/formatPrice/DASH, mockApi"
provides:
  - "Panel props titleIcon and titleId; PanelState prop testId"
  - "AvatarMark({ size?: 16 | 20 })"
  - "Receipt, ReceiptList, receiptsOf and receiptPhrase(action)"
  - "ChatMessage (assistant row, user bubble with pending/sent/failed states and Retry)"
  - "MessageList: always-mounted role=log with skeleton, history-error, empty and unavailable states, loading row and auto-scroll"
  - "Composer({ inputRef }): auto-grow, Enter to send, IME and pending guards, counter"
  - "ChatPanel({ headerAction, inputRef, titleId, className })"
affects: [03-07, 03-08, 03-09, phase-04-e2e]

actuals:
  tokens: 16500
  tasks: 2
  commits: 5
plan_head_before: 08e235ff9e4a02a5c9f964b64d63aaf6c163f01a
plan_head_after: e6da61b0a74eb0362e888c4a90e23af33cb2721e

tech-stack:
  added: []
  patterns:
    - "Panel states render inside the always-mounted log with `h-auto flex-1`, so they fill free space and leave room for local messages below"
    - "Receipt phrases are built as styled parts (ticker in Geist Mono 600, numbers tabular-nums) whose joined text is exactly receiptPhrase, which also feeds the title"
    - "Auto-scroll tracks 'within 48 px of the bottom' in a scroll listener and scrolls in a layout effect; programmatic scrolls reset the flag"
    - "Timestamps are formatted in MessageList from the store clock (useChatNow), never from Date.now() during render"

key-files:
  created:
    - frontend/features/chat/AvatarMark.tsx
    - frontend/features/chat/MessageList.tsx
    - frontend/features/chat/ChatMessage.tsx
    - frontend/features/chat/Receipt.tsx
    - frontend/features/chat/Composer.tsx
    - frontend/features/chat/Receipt.test.tsx
    - frontend/features/chat/Composer.test.tsx
  modified:
    - frontend/components/Panel.tsx
    - frontend/features/chat/ChatPanel.tsx
    - frontend/features/chat/ChatPanel.test.tsx

key-decisions:
  - "PanelState gained an optional testId so chat-empty, chat-history-error and chat-unavailable sit on the PanelState itself instead of wrapper divs (Panel.tsx is in this plan's files)"
  - "The empty state shows only when history is 'ready', there are no items and chat is not unavailable; an 'idle' store (before the first load) renders a blank log"
  - "'Has a conversation' means at least one sent item: a 503 in an empty conversation shows the PanelState with the failed bubble below it; with sent items it shows the compact role=status bar between the log and the composer"
  - "Retry keeps the Button's default md size (32 px) for a usable hit target"
  - "The Composer refocuses the textarea after a click on Send, so focus stays in the textarea on every successful send"
  - "ChatPanel keeps the 03-02 'h-full lg:w-[360px]' classes as its default, merged with className; plan 03-07 owns the layout"

patterns-established:
  - "Chat component tests seed chatStore.setState directly ({ history: 'ready', now: fixed }) and render ChatPanel alone; only interaction tests stub fetch with mockApi"
  - "jsdom layout values (scrollHeight, clientHeight) are stubbed on the element prototype inside try/finally for scroll and auto-grow tests"

requirements-completed: [CHATUI-01, CHATUI-02, CHATUI-03, CHATUI-04]

coverage:
  - id: D1
    description: "The conversation renders oldest first with data-role rows, the accent avatar mark on assistant rows, receipts, and a <time> per sent row from formatChatTime and the store clock"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#renders the conversation oldest first with roles, avatar marks and timestamps"
        status: pass
    human_judgment: false
  - id: D2
    description: "Markup, emoji, long words and newlines render literally as plain text with pre-wrap and overflow-wrap anywhere; no element is created from message text (T-03-18)"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#renders markup, emoji and long words literally as wrapping plain text"
        status: pass
    human_judgment: false
  - id: D3
    description: "History loading shows three aria-hidden skeleton shapes in the log; a history error shows chat-history-error whose Retry re-runs GET /api/chat; an empty history shows chat-empty with the exact copy"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows three hidden skeleton message shapes inside the log while history loads"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows the history error with a Retry that loads the conversation again"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows the empty state with the avatar mark and the copy when there is no history"
        status: pass
    human_judgment: false
  - id: D4
    description: "Receipts: receiptPhrase for every trade and watchlist outcome (formatQty, formatPrice, — for null, no 'at' clause for a null price), hooks and status word, verbatim reason line, 40 receipts watchlist-first with no collapsing, no list for zero actions"
    requirement: CHATUI-03
    verification:
      - kind: unit
        ref: "frontend/features/chat/Receipt.test.tsx (receiptPhrase, Receipt, ReceiptList: 20 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Pending bubble without timestamp plus the 'FinAlly is thinking…' row; failed bubble with down border, chat-error (role=alert) verbatim and chat-retry sending one POST; Retry disabled while pending; 409/502/504/422 shown verbatim with no refetch"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows a pending message without a timestamp and the thinking row"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#marks a failed message with the error verbatim and retries it with one POST"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows a %i send failure verbatim with Retry and refetches nothing (409/502/504/422)"
        status: pass
    human_judgment: false
  - id: D6
    description: "503: no Retry; chat-unavailable PanelState in an empty conversation, compact role=status bar between log and composer otherwise; composer disabled with the unavailable placeholder"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#shows a 503 failure without Retry and the unavailable panel state in an empty conversation"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#pins a compact unavailable bar between the log and the composer when a conversation exists"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#disables the composer while history loads and while chat is unavailable"
        status: pass
    human_judgment: false
  - id: D7
    description: "Composer: Enter sends once and clears with focus kept, Shift+Enter newline, IME and pending Enter ignored, Enter plus click posts once (T-03-33), Send disabled for blank/pending/loading/unavailable with no spinner, attributes, hint, counter from 1,800, 40 to 120 px auto-grow, inputRef passthrough"
    requirement: CHATUI-02
    verification:
      - kind: unit
        ref: "frontend/features/chat/Composer.test.tsx (12 tests)"
        status: pass
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#passes inputRef through to the composer textarea, so a parent can focus it"
        status: pass
    human_judgment: false
  - id: D8
    description: "Auto-scroll: first history render jumps to the bottom, a send always scrolls, a reply scrolls only within 48 px of the bottom"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatPanel.test.tsx#keeps the newest message in view by the auto-scroll rules"
        status: pass
    human_judgment: false
  - id: D9
    description: "Visual fidelity in a real browser: spacing, smooth scrolling, textarea growth, receipt truncation with ellipsis, and the panel's look against 03-UI-SPEC"
    verification: []
    human_judgment: true
    rationale: "jsdom has no layout or paint, so truncation, smooth scroll and pixel spacing need a browser check (plan 03-09 walkthrough)"

duration: 8min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 06: Chat Panel UI Summary

**The 03-02 tracer panel is now the full 03-UI-SPEC chat: an always-mounted `role="log"` with skeleton, history-error, empty and 503 states, assistant rows with the accent avatar mark, styled receipts in execution order, pending and failed user bubbles with verbatim errors and Retry, auto-scroll, and a composer with Enter-to-send, IME and pending guards, 40 to 120 px auto-grow and a 1,800+ character counter.**

## Performance

- **Duration:** about 8 min of execution (context reading excluded)
- **Started:** 2026-12-16T01:18:41Z
- **Completed:** 2026-12-16T01:27:04Z
- **Tasks:** 2 (both TDD)
- **Files modified:** 10

## Accomplishments

- `components/Panel.tsx`: `titleIcon` (aria-hidden, vertically centered before the h2) and `titleId` (overrides `useId()`, used by `aria-labelledby`); `PanelState` gains `testId`. Existing panels are unchanged.
- `features/chat/Receipt.tsx`: `receiptPhrase`, `Receipt` (Check or X icon, truncating phrase with the full text in `title`, the ticker in Geist Mono 600, numbers in `tabular-nums`, a status word that never truncates, a wrapping reason line), `receiptsOf` and `ReceiptList`.
- `features/chat/ChatMessage.tsx`: the assistant row (16 px mark column with a 2 px optical offset, text, receipts 8 px below, `<time>` 4 px below) and the user bubble (85 % max width, raised fill, small bottom-right corner, down border when failed, `AlertCircle` + `chat-error` + `chat-retry`).
- `features/chat/MessageList.tsx`: the log with all states, the loading row and the auto-scroll rules.
- `features/chat/Composer.tsx`: the composer from the UI-SPEC, and `ChatPanel` now composes `MessageList`, the compact unavailable bar and `Composer`, with `inputRef`, `titleId` and `className` props for plan 03-07.

## Task Commits

1. **Task 1: Conversation and receipts**
   - RED: `b586dfe` (test)
   - GREEN: `a827b20` (feat)
2. **Task 2: Composer**
   - RED: `00e20f6` (test)
   - GREEN: `574dbc0` (feat)
   - REFACTOR: `e6da61b` (timestamp formatting moved into `MessageList`, long lines wrapped)

## TDD Gate Compliance

- **Task 1 RED** (`b586dfe`): 16 new `ChatPanel` tests failed, and `Receipt.test.tsx` failed to load because `Receipt.tsx` did not exist yet. The markup test passed at RED because the tracer already rendered text literally, and it pins that behavior down.
  - **Machine evidence:** I ran the target `features/chat/ChatPanel.test.tsx > Panel title icon and id > renders the icon hidden before the title and uses the given title id` with `--reporter=tap-flat`. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`).
  - **Semantic assessment:** the target ran and failed on its planned assertion (`expected '_r_0_' to be 'wl-title'`), because `Panel` ignored `titleId`. There was no load, syntax or fixture fault.
- **Task 2 RED** (`00e20f6`): `Composer.test.tsx` failed to load because `Composer.tsx` did not exist yet, and the new `ChatPanel` composer test failed.
  - **Machine evidence:** the target `features/chat/ChatPanel.test.tsx > chat panel composer > disables the composer while history loads and while chat is unavailable` returned `RED_EVIDENCE_OK` (`target_test_failed`).
  - **Semantic assessment:** it failed on `expected false to be true`, because the 03-02 inline form left Send enabled while the history was loading.
- **GREEN:** after each feat commit, all `features/chat` and `components` tests pass. The full suite passes: 35 files, 524 tests, 1 pre-existing skip.
- **Evidence format note:** as in 03-05, the first assertion of each target was written as a one-line `toBe` comparison, because a multi-line jest-dom message makes the `tap-flat` report fail to parse (`invalid_record`).

## Files Created/Modified

- `frontend/components/Panel.tsx`: `titleIcon`, `titleId`, `PanelState.testId`
- `frontend/features/chat/AvatarMark.tsx`: Sparkles in accent, 16 or 20 px, aria-hidden
- `frontend/features/chat/Receipt.tsx`: phrases, receipt row and list
- `frontend/features/chat/ChatMessage.tsx`: assistant and user rows
- `frontend/features/chat/MessageList.tsx`: log, states, loading row, auto-scroll
- `frontend/features/chat/Composer.tsx`: textarea, Send, hint and counter
- `frontend/features/chat/ChatPanel.tsx`: panel composition and props
- `frontend/features/chat/Receipt.test.tsx` (new, 21 tests), `Composer.test.tsx` (new, 12 tests), `ChatPanel.test.tsx` (16 state tests, 2 Panel tests and 2 composer tests added; the 4 tracer tests are unchanged and still pass)

## Decisions Made

See `key-decisions` in the frontmatter. In short:

- `PanelState` takes a `testId`, so the state hooks sit on the state itself rather than on wrapper divs.
- The empty state shows only once the history is `ready`.
- "Has a conversation" means at least one sent item. That decides between the 503 panel state and the compact bar.
- Retry keeps the default button size.
- A click on Send refocuses the textarea.
- `ChatPanel` keeps the tracer's size classes as its defaults, and plan 03-07 overrides them through `className`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `PanelState` had no way to carry a test id**
- **Found during:** Task 1
- **Issue:** The `chat-empty`, `chat-history-error` and `chat-unavailable` hooks belong on a `PanelState`, but `PanelState` accepted no `data-testid`.
- **Fix:** Added an optional `testId` prop to `PanelState` in `components/Panel.tsx`, which is in this plan's file list. Existing callers are unchanged.
- **Verification:** The state tests and the existing `primitives.test.tsx` pass.
- **Committed in:** `a827b20`

**2. [Test-only] Receipt role assertion uses the implicit role**
- **Found during:** Task 1 GREEN
- **Issue:** The RED test asserted an explicit `role="listitem"` attribute on the `<li>`. Writing that role out is redundant markup, since `<li>` already has it.
- **Fix:** The test now asserts `getByRole("listitem")` is the receipt, which checks the same behavior.
- **Committed in:** `a827b20`

---

**Total deviations:** 2 (1 blocking fix inside the declared files, 1 test-assertion refinement)
**Impact on plan:** None on scope. Both changes stay within `files_modified`.

## Issues Encountered

- `next build` fails inside the command sandbox because Turbopack's CSS worker binds a local port ("Operation not permitted"). This is the same environment restriction 03-02 hit. Run outside the sandbox, the build succeeds and `frontend/out/index.html` exists.

## Known Stubs

None. Every rendered value comes from the chat store or the server.

## Verification

- `npm --prefix frontend test -- features/chat components`: passes
- `npm --prefix frontend test`: 35 files passed and 1 skipped; 524 passed and 1 skipped
- `npm --prefix frontend run lint` and `npm --prefix frontend run typecheck`: clean
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html`: passes (outside the sandbox)
- Acceptance greps:
  - Task 1: `titleIcon` in `Panel.tsx` 4, `export function receiptPhrase` 1, `chat-history-error` in `MessageList.tsx` 1, `whitespace-pre-wrap` in `ChatMessage.tsx` 1
  - Task 2: `isComposing` 1, the hint string 1, `maxLength={2000}` 1
  - Key links: `retryChat(` in `ChatMessage.tsx`, `sendChat(` in `Composer.tsx`, `formatChatTime(` in `MessageList.tsx`, and `role="log"` in `MessageList.tsx`
  - No raw-HTML injection prop in `features/chat` or `Panel.tsx`

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 03-07 can import `ChatPanel({ headerAction, inputRef, titleId, className })`, `AvatarMark` and `Panel`'s `titleId` for the docked panel, rail and drawer.
- Plan 03-08 (glow trigger, hidden-panel toast) does not depend on any further change here.
- The Phase 4 Playwright suite can rely on every chat test id in the 03-UI-SPEC "Test Hooks" list that this plan owns.

## Self-Check: PASSED

- FOUND: AvatarMark.tsx, MessageList.tsx, ChatMessage.tsx, Receipt.tsx, Composer.tsx, Receipt.test.tsx, Composer.test.tsx
- FOUND: commits `b586dfe`, `a827b20`, `00e20f6`, `574dbc0` and `e6da61b` are ancestors of HEAD
