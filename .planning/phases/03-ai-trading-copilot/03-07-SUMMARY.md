---
phase: 03-ai-trading-copilot
plan: 07
subsystem: ui
tags: [react, zustand, useSyncExternalStore, matchMedia, localStorage, dialog, tailwind, vitest, tdd]

requires:
  - phase: 03-ai-trading-copilot
    provides: "03-03 drawer-enter utility; 03-05 chat store (useChatPending, _resetChatForTests); 03-06 ChatPanel({ headerAction, inputRef, titleId, className }) and AvatarMark"
  - phase: 02-trading-workstation
    provides: "Workstation grid with the chat-slot aside, Header, Button/IconButton, Dialog open/close pattern, dialog::backdrop scrim"
provides:
  - "lib/chat/chatLayoutStore.ts: COLLAPSE_KEY, DESKTOP_QUERY, useChatCollapsed, setChatCollapsed, useIsDesktop, chatLayoutStore, openChatDrawer, closeChatDrawer, useChatDrawerOpen, registerChatToggle, focusChatToggle, isChatVisible, _resetChatLayoutForTests"
  - "testing/media.ts: stubMatchMedia(matches), changeMatchMedia(matches), desktop and narrow predicates"
  - "ChatDock (360 px panel or 48 px rail at xl), ChatRail, ChatDrawer (native modal dialog below xl), ChatToggle (header, xl:hidden)"
  - "Test hooks chat-rail, chat-collapse, chat-expand, chat-drawer, chat-close, chat-toggle"
  - "Header wraps at lg instead of md"
affects: [03-08, 03-09, phase-04-e2e]

actuals:
  tokens: 12000
  tasks: 2
  commits: 4
plan_head_before: a9daf8609e43bacba3a01ad9081c8734173e3934
plan_head_after: ce4c0c7b4b53e10ef00cce3e281b4d96b2a6aa1f

tech-stack:
  added: []
  patterns:
    - "Browser-only state (localStorage flag, media query) is read through useSyncExternalStore with a server snapshot (expanded, docked), so the static export hydrates without a mismatch"
    - "The collapse flag keeps an in-memory override ahead of storage, so a browser that refuses writes still collapses for the page view; a storage event from another tab clears it"
    - "Focus moves only after a user toggle: a ref set in the click handler and consumed by an effect on the new layout, never on the first paint"
    - "Tests that need a viewport call stubMatchMedia(desktop | narrow); vitest.setup's vi.unstubAllGlobals() restores the default after every test"

key-files:
  created:
    - frontend/lib/chat/chatLayoutStore.ts
    - frontend/lib/chat/chatLayoutStore.test.ts
    - frontend/testing/media.ts
    - frontend/features/chat/ChatDock.tsx
    - frontend/features/chat/ChatRail.tsx
    - frontend/features/chat/ChatDrawer.tsx
    - frontend/features/chat/ChatToggle.tsx
    - frontend/features/chat/ChatLayout.test.tsx
  modified:
    - frontend/features/Workstation.tsx
    - frontend/features/Workstation.test.tsx
    - frontend/features/header/Header.tsx
    - frontend/features/header/Header.test.tsx
    - frontend/features/chat/ChatPanel.test.tsx

key-decisions:
  - "Added focusChatToggle() next to registerChatToggle(), so the drawer returns focus without reading the module variable directly"
  - "The rail's pending status is a span with role=status and the aria-label wrapping an aria-hidden Loader2, rather than role and label on the svg itself, for a reliable accessible name"
  - "_resetChatLayoutForTests also removes finally:chat-collapsed from localStorage and clears the toggle registration, so plan 03-08's tests need only one reset call"
  - "If window.matchMedia is missing entirely, useIsDesktop and isChatVisible treat the viewport as docked (the server snapshot)"
  - "The drawer's ChatPanel drops its own border and radius (border-0 rounded-none) because the dialog draws the left border and left radius"

patterns-established:
  - "Layout tests render the whole Workstation with mockApi and wait for chat-empty before focus assertions, because the composer is disabled while history loads"

requirements-completed: [CHATUI-01, CHATUI-02]

coverage:
  - id: D1
    description: "Layout store: exact 'true' collapses, any other value or an unreadable store is expanded, writes persist and notify, cross-tab storage event, server snapshots expanded and docked, media change followed, drawer open/close, isChatVisible per viewport, reset"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatLayoutStore.test.ts (11 tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "From 1280 px up the chat-slot aside holds the 360 px chat-panel; chat-collapse swaps it for chat-rail and focuses chat-expand; chat-expand restores the panel and focuses chat-input; the rail survives a remount with no focus move on first paint"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatLayout.test.tsx#chat layout from 1280 px up"
        status: pass
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#docks the chat panel in the chat slot from 1280 px up, with a collapse control"
        status: pass
    human_judgment: false
  - id: D3
    description: "While a reply is pending and the panel is hidden: role=status 'FinAlly is replying' spinner in the rail, and the header toggle shows a spinner named 'Open FinAlly AI (replying)'"
    requirement: CHATUI-02
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatLayout.test.tsx#shows a replying spinner in the rail while a reply is pending"
        status: pass
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx#swaps the toggle icon for a spinner and says so while a reply is pending"
        status: pass
    human_judgment: false
  - id: D4
    description: "Below 1280 px: empty aside, chat-toggle opens chat-drawer via showModal with focus in chat-input; Esc, chat-close and a scrim click close it with focus back on chat-toggle; closing keeps a pending request; growing past 1280 px closes the drawer and docks the same conversation"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/chat/ChatLayout.test.tsx#chat layout below 1280 px (7 tests)"
        status: pass
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#leaves the chat slot empty below 1280 px, with the panel in the drawer"
        status: pass
    human_judgment: false
  - id: D5
    description: "Header: chat toggle between the status pill and Reset account with aria-expanded, aria-controls, title, ghost 32 px / 44 px coarse, xl:hidden; header wraps at lg (lg:h-16 lg:flex-nowrap lg:py-0, stats lg:order-none lg:w-auto)"
    requirement: CHATUI-01
    verification:
      - kind: unit
        ref: "frontend/features/header/Header.test.tsx (4 new tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Backstop B2: at 1280x720 with the chat expanded (center column about 552 px), the header total, positions table and stacked heatmap and P&L chart do not clip a 7-figure value"
    requirement: CHATUI-01
    verification: []
    human_judgment: true
    rationale: "jsdom does not lay out or measure; clipping needs a real browser at 1280x720 (end-of-phase visual check)"
  - id: D7
    description: "Backstop B3: at 768 px and 1024 px with the chat toggle present, Reset account is fully on screen and row 1 fits; the one-row header fits at 1024 to 1279 px; the toggle opens the drawer"
    requirement: CHATUI-01
    verification: []
    human_judgment: true
    rationale: "Header fit and the drawer's real position, scrim and animation need a real browser at those widths (end-of-phase visual check)"

duration: 5min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 07: Chat Placement Summary

**The chat docks at 1280 px and up as a 360 px panel that collapses to a 48 px rail, persisted in localStorage `finally:chat-collapsed` through `useSyncExternalStore`. Below 1280 px it opens as a native modal drawer from a new header toggle, and the header now wraps at `lg` so Reset account stays on screen.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-12-16T01:32:18Z
- **Completed:** 2026-12-16T01:37:05Z
- **Tasks:** 2
- **Files modified:** 13

## Accomplishments

- `chatLayoutStore` holds the collapse flag, the desktop media query, the drawer state, the toggle focus-return target and `isChatVisible()`, which plan 03-08 uses to decide on the "FinAlly replied" toast. Nothing reads `window` while rendering on the server. The server snapshots are expanded and docked.
- `ChatDock` renders the 360 px `ChatPanel` with a `PanelRightClose` collapse button, or the 48 px `ChatRail`. Collapse is instant. Focus goes to the expand button after a collapse and to the textarea after an expand, and never moves on the first paint. While a reply is pending, the rail shows a spinner with `role="status"` named "FinAlly is replying".
- `ChatDrawer` is a native `<dialog id="chat-drawer">`. It is fixed to the right edge at `h-dvh`, 360 px wide with `max-w-[calc(100vw-32px)]`, has a left border and left radius, and uses `drawer-enter`. It opens with `showModal()` and focuses the textarea. Esc (cancel, with the native close prevented), the `X` close button and a scrim click all close it and return focus to the toggle. It keeps its `ChatPanel` mounted while closed, and it closes the drawer state when it unmounts, so growing past 1280 px hands the conversation to the docked panel.
- `ChatToggle` is a ghost 32 px icon button (44 px on coarse pointers, `xl:hidden`) placed between the status pill and Reset account. It shows a muted `Sparkles` icon, or a spinning `Loader2` plus "(replying)" in its name while a reply is pending.
- The Workstation aside renders `ChatDock` only from 1280 px up (`empty:hidden lg:min-h-0 xl:pl-4`). The drawer renders outside it, so only one `ChatPanel` is ever mounted.
- The header wraps at `lg` instead of `md`, for both the header row classes and the stats group order and width.

## Task Commits

1. **Task 1: Layout store, docked panel and persisted rail at 1280 px and up**
   - RED: `77ea5fe` (test)
   - GREEN: `c4c640d` (feat)
2. **Task 2: Drawer and header toggle below 1280 px, and the header wrap fix**
   - RED: `810e47c` (test)
   - GREEN: `ce4c0c7` (feat)

No REFACTOR commits were needed.

## TDD Evidence

- **Task 1 RED** (`77ea5fe`): `chatLayoutStore.test.ts` and `ChatLayout.test.tsx` failed to load because `chatLayoutStore.ts` did not exist yet. `ChatPanel.test.tsx` also failed to load, because it imports the reset helper.
  - **Machine evidence:** the target `features/Workstation.test.tsx > Workstation > docks the chat panel in the chat slot from 1280 px up, with a collapse control` was run with `--reporter=tap-flat`, and `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`).
  - **Semantic assessment:** the target ran and failed on its planned first assertion (`expected false to be true`), because the slot had no `chat-collapse` control. There was no load, syntax or fixture fault.
- **Task 2 RED** (`810e47c`): 12 tests failed across `ChatLayout.test.tsx` (the below-xl cases), `Header.test.tsx` and `Workstation.test.tsx`. Every file loaded.
  - **Machine evidence:** the target `features/header/Header.test.tsx > Header > renders the chat toggle between the status pill and Reset account` returned `RED_EVIDENCE_OK` (`target_test_failed`).
  - **Semantic assessment:** the target failed on its planned assertion because no `chat-toggle` was rendered in the header.

## Files Created/Modified

- `frontend/lib/chat/chatLayoutStore.ts`: the collapse flag, desktop query, drawer state, toggle registry and `isChatVisible`
- `frontend/lib/chat/chatLayoutStore.test.ts`: the store's unit tests, including a `renderToString` check of both server snapshots
- `frontend/testing/media.ts`: the `matchMedia` stub with change events
- `frontend/features/chat/ChatDock.tsx`: the docked panel or rail, with focus moves
- `frontend/features/chat/ChatRail.tsx`: the 48 px rail with expand, mark and pending spinner
- `frontend/features/chat/ChatDrawer.tsx`: the modal drawer below 1280 px
- `frontend/features/chat/ChatToggle.tsx`: the header toggle
- `frontend/features/chat/ChatLayout.test.tsx`: layout behavior through the whole Workstation at both viewports
- `frontend/features/Workstation.tsx`: dock in the aside from xl, drawer outside it below; comments updated
- `frontend/features/header/Header.tsx`: the toggle in the right group; wraps at `lg`
- `frontend/features/Workstation.test.tsx`, `frontend/features/header/Header.test.tsx`, `frontend/features/chat/ChatPanel.test.tsx`: viewport-aware slot, toggle and wrap tests. The tracer now runs in desktop mode.

## Decisions Made

- Added `focusChatToggle()` next to `registerChatToggle()`, so the drawer returns focus through the store module instead of reading the module variable directly.
- The rail's status is a `<span role="status" aria-label="FinAlly is replying">` around an `aria-hidden` `Loader2`. This gives the status a reliable accessible name.
- `_resetChatLayoutForTests()` also removes the localStorage key and clears the toggle registration.
- If `matchMedia` is missing, the viewport counts as docked, the same as the server snapshot.
- Inside the drawer, the `ChatPanel` drops its own border and radius, because the dialog draws them.

## Deviations from Plan

None in scope. The plan's file list was followed exactly. There is one small interface addition: `focusChatToggle()` is exported alongside the listed `registerChatToggle()`. It is additive, and the interface plan 03-08 relies on (`isChatVisible`, `_resetChatLayoutForTests`) is unchanged.

**Total deviations:** 0 auto-fixed.
**Impact on plan:** none.

## Issues Encountered

- `next build` failed inside the sandbox with `binding to a port: Operation not permitted`, because Turbopack's CSS loader needs a local port. It was re-run outside the sandbox, as the orchestrator notes anticipated, and passed: `frontend/out/index.html` exists. The `out/` directory is gitignored.

## Verification

- `npm --prefix frontend test`: 37 files passed and 1 skipped (the pre-existing perf spike); 552 tests passed and 1 skipped.
- `npm --prefix frontend run lint` and `npm --prefix frontend run typecheck`: clean.
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html`: passed (run outside the sandbox).
- Acceptance greps:
  - `finally:chat-collapsed` in the store: 1
  - `useSyncExternalStore` in the store: 4
  - `chat-collapse` in ChatDock: 1
  - `xl:hidden` in ChatToggle: 1
  - `lg:flex-nowrap` in Header: 1
  - `md:flex-nowrap` in Header: 0
- Backstops B2 and B3 (the `<human-check>`) are left for the end-of-phase visual pass in a real browser: no 7-figure clipping at 1280x720 with the chat expanded, and the header fitting at 768 px and 1024 px.

## Known Stubs

None. Every layout value comes from the layout store, the chat store or the media query.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 03-08 can import `isChatVisible()` and `_resetChatLayoutForTests()` to decide on the hidden-reply toast.
- Phase 4 Playwright runs at 1280x720, so it gets the docked panel. Clear `localStorage` between tests so the panel starts expanded.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED
