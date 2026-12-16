---
phase: 03-ai-trading-copilot
plan: 08
subsystem: ui
tags: [react, zustand, vitest, nextjs, chat, a11y]

requires:
  - phase: 03-ai-trading-copilot
    provides: "03-03 highlightStore (highlightTickers), 03-05 chat store (sendChat, reconcile, clearChat generation), 03-07 chatLayoutStore (isChatVisible) and testing/media.ts"
provides:
  - "Chat store afterReply: glow of executed tickers (source ai) after the post-reply refetch"
  - "Hidden-panel toasts: 'FinAlly replied' (with an action summary) and 'FinAlly couldn't reply'"
  - "Desktop 503 live-region conformance case covering chat-log, chat-error and chat-unavailable"
  - "Dev-only experimental.proxyTimeout of 60 s, with a README note"
affects: [phase-04 e2e, chat, verification]

actuals:
  tokens: 7825
  tasks: 2
  commits: 3
plan_head_before: aa2463fe1c0193cd1fc56d170e096d5514a10db9
plan_head_after: 80f9ed0baf2913a6d609c5ed6a963b84dc446cbd

tech-stack:
  added: []
  patterns:
    - "Post-reply side effects (refetch, glow, toast) live in one private afterReply, shared by the direct and reconcile success paths"
    - "Glow and toast derive only from server action results; a newer generation (reset) skips both"

key-files:
  created: []
  modified:
    - frontend/lib/chat/chatStore.ts
    - frontend/lib/chat/chatStore.test.ts
    - frontend/features/Workstation.test.tsx
    - frontend/features/conformance.test.tsx
    - frontend/next.config.ts
    - frontend/README.md

key-decisions:
  - "afterReply takes a refetched flag: the reconcile path already re-read the account alongside the conversation, so a stored turn glows without a second loadAll"
  - "The failure toast is pushed from fail(), which only runs for a current (non-stale) send, so 502/503/504/409/422, network and timeout failures all toast when hidden and a dropped reply never does"
  - "A stale generation after the refetch skips the toast as well as the glow: nothing is announced for a cleared account"
  - "Detail line joins only non-zero counts: '2 executed', '1 executed · 1 failed', '1 failed'; omitted when the reply had no actions"

patterns-established:
  - "Phase 2 live-region announcements factored into announcePhase2() and liveRegionKinds() so each phase's conformance case asserts exact set equality"

requirements-completed: [CHATUI-04, CHATUI-05]

coverage:
  - id: D1
    description: "Executed chat actions glow their de-duplicated tickers (source ai) after the post-reply refetch; failed actions, failed requests and stale replies never glow; reconciled stored turns glow"
    requirement: CHATUI-05
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#after a reply: the glow (CHATUI-05)"
        status: pass
      - kind: automated_ui
        ref: "frontend/features/Workstation.test.tsx#glows the AAPL position row after 'buy 1 AAPL' in the docked chat"
        status: pass
    human_judgment: false
  - id: D2
    description: "A reply or failure while the panel is hidden pushes exactly one summarizing toast; none while visible"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#after a reply: the hidden-panel toast (CHATUI-04)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Live regions are exactly the Phase 2 set plus chat-log, chat-error and chat-unavailable on desktop after a 503; prices never inside a live region"
    verification:
      - kind: automated_ui
        ref: "frontend/features/conformance.test.tsx#adds only the chat log, a send error and the 503 bar on desktop after a 503"
        status: pass
    human_judgment: false
  - id: D4
    description: "next dev no longer cuts a chat request at 30 s (experimental.proxyTimeout 60 s in the dev branch only)"
    verification:
      - kind: other
        ref: "NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html; npm --prefix frontend run typecheck"
        status: pass
    human_judgment: true
    rationale: "Only a live next dev session with a slow LLM reply shows the 504 copy instead of the network error; no automated check runs the dev proxy"

duration: 5min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 08: Chat Integration Summary

**The chat store now ends every accepted reply in `afterReply`: it awaits the account refetch, then glows the executed tickers with `highlightTickers(tickers, "ai")`, and pushes one "FinAlly replied" or "FinAlly couldn't reply" toast when `isChatVisible()` is false. The conformance sweep covers the chat's live regions, and the dev proxy waits 60 s, so the backend's 504 reaches the UI.**

## Performance

- **Duration:** about 5 min of execution (context reading excluded)
- **Started:** 2026-12-16T01:39:45Z
- **Completed:** 2026-12-16T01:44:15Z
- **Tasks:** 2 (Task 1 TDD)
- **Files modified:** 6

## Accomplishments

- `lib/chat/chatStore.ts`:
  - `executedTickers(reply)` collects executed watchlist changes and then executed trades, de-duplicated, in reply order.
  - `afterReply(reply, generation, refetched)` awaits `loadAll()` (unless the reconcile already ran it), checks the generation, then calls `highlightTickers(..., "ai")`. If the panel is hidden, it toasts `success` or `error` with the detail "N executed · M failed".
  - `fail()` toasts "FinAlly couldn't reply" with the error copy when the panel is hidden.
  - The old `hasExecuted` is gone.
- Typing "buy 1 AAPL" in the docked chat ends with `position-row-AAPL` carrying `data-highlight="ai"` after the portfolio refetch (Workstation test).
- Conformance: a new desktop case with history present and a 503. It asserts that the live regions are exactly the Phase 2 set plus `chat-log`, `chat-error` and `chat-unavailable`, that no chat toast fires while the panel is visible, and that no price sits inside a live region. The existing case keeps its set equality through the shared helpers.
- `next.config.ts` (dev branch only): `experimental: { proxyTimeout: 60_000 }`. `README.md` gains a "Why `proxyTimeout`" section, and the dev loop now lists three dev-only settings.

## Task Commits

1. **Task 1: Glow after executed actions and the hidden-panel toast**
   - RED: `f890b16` (test)
   - GREEN: `57323f6` (feat)
   - REFACTOR: none needed
2. **Task 2: Live-region conformance for the chat, and the dev proxy timeout**: `80f9ed0` (feat)

## TDD Gate Compliance

- **RED** (`f890b16`): 7 store tests and the Workstation glow test failed on their assertions. Every file loaded. The negative tests (no glow for failed actions or failed requests, a stale reset, no toast while visible) passed at RED, which is expected: they pin behavior that holds trivially before the feature exists.
  - **Machine evidence:** I ran the target `lib/chat/chatStore.test.ts > chat store > after a reply: the glow (CHATUI-05) > glows the de-duplicated executed tickers once, as ai, after the refetch` with `--reporter=tap-flat`. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`, 48 tests, 1 failure, which was the target).
  - **Semantic assessment:** the target ran and failed on its planned first assertion (`glows.length` was 0, expected 1), because the store never called `highlightTickers`. There was no load, syntax or fixture fault.
- **GREEN** (`57323f6`): `npm --prefix frontend test -- lib/chat features/Workstation.test.tsx` passes 68 of 68. The full suite also passes.

## Files Created/Modified

- `frontend/lib/chat/chatStore.ts`: `afterReply`, `executedTickers`, `actionSummary`, and the failure toast in `fail()`
- `frontend/lib/chat/chatStore.test.ts`: 13 new tests covering the glow (5) and the toast (8); the highlight, toast and layout stores are reset in `beforeEach`
- `frontend/features/Workstation.test.tsx`: the end-to-end glow test in the docked chat; resets the highlight, toast and layout stores
- `frontend/features/conformance.test.tsx`: the desktop 503 live-region case, plus the shared `announcePhase2`, `liveRegionKinds` and `expectNoPriceAnnounced` helpers
- `frontend/next.config.ts`: dev-only `experimental.proxyTimeout`
- `frontend/README.md`: "Why `proxyTimeout`"

## Decisions Made

See `key-decisions` in the frontmatter. In short:

- The reconcile path does not refetch twice.
- The failure toast lives in `fail()`, so it covers every current failure path.
- A reset during the refetch suppresses both the glow and the toast.
- The detail line lists only the non-zero counts.

## Deviations from Plan

None. The plan was executed as written, within its declared files.

**Total deviations:** 0 auto-fixed.
**Impact on plan:** none.

## Issues Encountered

- `next build` (Turbopack's PostCSS worker) needs to bind a local port, which the sandbox blocks (`Operation not permitted`). As the orchestrator expected, I re-ran the build outside the sandbox. It passed, and `frontend/out/index.html` exists.

## Verification

- `npm --prefix frontend test`: 37 files passed and 1 skipped; 567 tests passed and 1 skipped (pre-existing skip)
- `npm --prefix frontend run lint` and `typecheck`: clean
- `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html`: passes (outside the sandbox)
- Acceptance greps:
  - `highlightTickers(` in `chatStore.ts`: 1
  - `isChatVisible()` in `chatStore.ts`: 2
  - `proxyTimeout` in `next.config.ts`: 1
  - `proxyTimeout` in `README.md`: 2

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- The phase's integration is complete: "buy 10 NVDA" in the chat executes, refetches and then glows the row, the tile and the watchlist entry.
- Two items are still open for the end of the phase:
  - Backstop B1: a real-browser check that all three glow surfaces animate.
  - A live `next dev` check that a slow LLM reply shows the 504 copy.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED
