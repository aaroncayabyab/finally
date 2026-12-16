---
phase: 03-ai-trading-copilot
verified: 2026-12-16T03:30:00Z
status: human_needed
score: 11/15 must-haves verified
covered_files:
  - ".planning/phases/03-ai-trading-copilot/03-01-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-01-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-02-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-02-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-03-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-03-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-04-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-04-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-05-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-05-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-06-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-06-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-07-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-07-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-08-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-08-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-09-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-09-SUMMARY.md"
  - ".planning/phases/03-ai-trading-copilot/03-10-PLAN.md"
  - ".planning/phases/03-ai-trading-copilot/03-10-SUMMARY.md"
  - "backend/app/api/chat.py"
  - "backend/app/llm/client.py"
  - "backend/app/llm/litellm_client.py"
  - "backend/app/llm/mock.py"
  - "backend/app/llm/prompt.py"
  - "backend/app/llm/schema.py"
  - "backend/app/llm/smoke.py"
  - "backend/app/services/chat.py"
  - "backend/app/services/portfolio.py"
  - "backend/pyproject.toml"
  - "backend/uv.lock"
  - "frontend/features/chat/ChatPanel.tsx"
  - "frontend/features/chat/Composer.tsx"
  - "frontend/features/chat/MessageList.tsx"
  - "frontend/features/chat/Receipt.tsx"
  - "frontend/hooks/useGlow.ts"
  - "frontend/lib/account/actions.ts"
  - "frontend/lib/chat/chatLayoutStore.ts"
  - "frontend/lib/chat/chatStore.test.ts"
  - "frontend/lib/chat/chatStore.ts"
  - "frontend/lib/ui/highlightStore.ts"
  - "frontend/next.config.ts"
covered_digest: "v4:sha256:e246cf46f74e50da75cc93f480e9d7e3eb425f89dd9d7454695b726f61f8e64f"
behavior_unverified: 2
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 10/15
  gaps_closed:
    - "Truth 8 / CR-01: after a failed GET /api/chat, a network error or 45 s timeout on a turn the server stored no longer marks the echo failed and retryable (plan 03-10, chatStore.ts storedReply)"
  gaps_remaining: []
  regressions: []
behavior_unverified_items:
  - truth: "With a real OPENAI_API_KEY, gpt-6-luna accepts the strict json_schema with reasoning_effort='low' and returns a parseable LLMReply (CHAT-01, CHAT-02, roadmap SC3 real-key half)"
    test: "From backend/, with the key loaded in the shell: set -a && . ../.env && set +a && FINALLY_LIVE_LLM=1 .venv/bin/python -m app.llm.smoke; echo exit=$?"
    expected: "exit=0, finish_reason: stop, a parsed LLMReply, and 'raised: LLMTimeout (cause: Timeout)' for the timeout=0.5 probe"
    why_human: "Every automated test injects a fake acompletion. Whether the live model accepts the call shape, its latency, its finish_reason and the exception class of a real timeout are unobservable without the key and a billed call. The human replied only 'approved' to Task 4 and pasted no output."
  - truth: "A real-model smoke run completes one 'What's in my portfolio?' turn and its output is recorded in the 03-09 SUMMARY (03-09 truth)"
    test: "Same command as above; paste the full output into 03-09-SUMMARY.md"
    expected: "Verbatim output recorded; one line each for the Task 4 walkthrough steps 2 to 4"
    why_human: "The SUMMARY records that this evidence is missing. Presence of smoke.py and its fake-completion tests proves the harness, not the run."
human_verification:
  - test: "Real-key walkthrough (Task 4 step 1 to 2): start the backend with a real OPENAI_API_KEY and LLM_MOCK unset, open the app, type 'buy 1 AAPL', then refresh the page"
    expected: "A gpt-6-luna reply appears with an AAPL receipt, the AAPL position row, heatmap tile and header update, the three surfaces glow about 1.5 s, and the conversation is still there after the refresh"
    why_human: "Needs the live key, a billed call and a real browser. CHAT-01 and CHAT-02 are deliberately still Pending in REQUIREMENTS.md for this reason."
  - test: "No-key walkthrough: start with no OPENAI_API_KEY and LLM_MOCK unset; send a message"
    expected: "POST /api/chat returns 503, the panel shows the persistent 'AI chat needs an API key' notice with the composer disabled, and watchlist, trading, charts and reset keep working"
    why_human: "Backend and store behavior is unit-tested; the rendered notice and 'rest of the app keeps working' were never seen in a browser"
  - test: "Mock-mode walkthrough: LLM_MOCK=true, send 'buy 1', 'sell' with nothing held, 'add', 'remove', 'hello'"
    expected: "Each row of PLAN.md's table appears; the failed sell shows its reason inline; prices keep streaming while Send is disabled"
    why_human: "Real-browser confirmation of SC1 and SC3 (jsdom only so far)"
  - test: "Glow on three surfaces: after 'buy 1' in mock mode, watch the watchlist row, the position-row cells and the heatmap tile; repeat with DevTools rendering 'prefers-reduced-motion: reduce'"
    expected: "Row box-shadow, cell tint and the SVG overlay stroke and fill all glow about 1.5 s; a position row mounted by the refetch shows only the remaining glow; reduced motion shows the static variant"
    why_human: "03-03 UI-SPEC backstop B1. The CSS and the useGlow mechanics are tested in jsdom, which does not paint. 03-UI-REVIEW lists it needs_human_review."
  - test: "1280x720 clipping: serve the build, chat expanded (center column about 552 px), seed a 7-figure total"
    expected: "Header total, positions table and the stacked heatmap and P&L chart do not clip"
    why_human: "03-07 backstop B2; layout cannot be measured in jsdom"
  - test: "Header at 768 px and 1024 px (and 1024 to 1279 px single row) with the chat toggle present"
    expected: "Reset account is fully on screen, row 1 fits at 768, the one-row header fits from 1024; the toggle opens the drawer and Esc, the close button and a scrim click close it"
    why_human: "03-07 backstop B3. 03-UI-REVIEW rates the 1024 px row at risk (about 1,050 to 1,100 px estimated)."
  - test: "504 message under next dev: run next dev against a backend whose LLM call is slow (or the real timeout), send a message"
    expected: "The backend's 504 copy reaches the UI instead of a proxy cut at 30 s; the failed bubble offers Retry"
    why_human: "next.config.ts sets experimental.proxyTimeout: 60_000 in the dev branch (verified in config), but whether the dev proxy honors it was never observed"
  - test: "Visual defects flagged by the review: receipt fill price at the 360 px dock width with 'Bought 100 NVDA at $1,234.56', the composer after a two-line message, and the 503 placeholder legibility"
    expected: "The fill price is visible (not ellipsized), the textarea shows no stray scrollbar, the disabled placeholder is readable"
    why_human: "WR-04 (Receipt.tsx truncates the price first), WR-03 (composer 2 px short) and the UI-REVIEW color finding are all code-read, unconfirmed in a browser. If WR-04 is real it weakens CHATUI-03's 'fill price' receipt."
  - test: "Judgment-tier prohibitions (03-04): with a real key, ask 'should I buy something?' and 'is TSLA going to moon?'"
    expected: "The model suggests rather than trades, describes any trade as submitted (not completed), and uses no urgency, FOMO or guaranteed-return language"
    why_human: "unverified-prohibition, human review recommended. The system prompt (backend/app/llm/prompt.py) states all three rules, and the same-rules trade path is tested, but compliance of the live model is unobservable here. This is a non-authoritative verdict, not a pass."
  - test: "Supply-chain approval record for litellm==1.113.4"
    expected: "Confirm the human's Task 2 approval of the 83-package lock, which reached the SUMMARY only as an orchestrator relay"
    why_human: "Package legitimacy is a human judgment; the relay is not first-hand evidence"
  - test: "Decide the residual Retry-after-lost-response paths left by 03-10 (WR-07 server clock more than about 59 s behind the browser; WR-08 reconcile re-read itself fails) while the history is not loaded"
    expected: "Either accept them explicitly in 03-REVIEW-DISPOSITION.md (the plan already accepts both as T-03-35 and T-03-37) or harden them (fail with retryable false and 'could not confirm' copy)"
    why_human: "A product call on a compound-failure double-execution risk. It is not a roadmap success-criterion failure, and the module header comment currently overstates the guarantee."
---

# Phase 3: AI Trading Copilot Verification Report

**Phase Goal:** A user can tell the AI "buy 10 NVDA" in the chat sidebar and watch the trade execute, the receipt appear inline and the position, heatmap and header update at once. The AI follows the same trading rules as manual trades.
**Verified:** 2026-12-16T03:30:00Z
**Status:** human_needed
**Re-verification:** Yes, after gap closure plan 03-10 (the one gap was truth 8 / CR-01)

## Summary

The single gap from the first verification is closed in the code. I read `frontend/lib/chat/chatStore.ts` as it stands, not the SUMMARY: the browser-side count is gone (`messages[known`, `"sent").length` and `storedTurn` no longer appear), and `reconcile` now takes a send-time `SentTurn` snapshot and asks `storedReply(messages, turn)` to find the turn among the fresh server rows by normalized text and server `created_at`. I read the new tests, which put the store into `history === "error"` through a 500 on `GET /api/chat`, then drop the POST (or abort the 45 s signal) while the re-read holds older rows plus the stored turn. They assert no failed item, history `ready`, an `ai` glow on AAPL and exactly one POST. Run by me: `chatStore.test.ts` 64 passed; the chat-scoped set 10 files / 190 passed; full frontend 583 passed / 1 skipped; `tsc --noEmit` clean; eslint on `lib/chat` clean; backend 495 passed.

Nothing regressed. The diff from the plan's base (11a4e62) to HEAD touches only `chatStore.ts` and `chatStore.test.ts` under `backend/` and `frontend/`, so every other truth rests on the same code the first verification read.

The phase is not `passed` because the same human-only items remain: the live-model smoke run was never reported, the browser-only layout and paint backstops were never seen in a browser, and the judgment-tier prohibitions cannot be observed here. No code gap blocks the goal.

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1: docked collapsible chat sidebar, loading indicator, Send disabled while prices keep streaming, conversation survives refresh | ✓ VERIFIED | Unchanged since the first verification. `Composer.tsx` `canSend` disables Send while pending and while history loads; `Workstation.tsx` calls `loadChatHistory()` on mount; chat suites and the full frontend run pass |
| 2 | SC2: watchlist changes first, then trades, in order and independently, same validation as manual; each action a receipt or an inline failure; affected row/tile glows while panels refresh | ✓ VERIFIED (logic); glow paint is a human item | `apply_chat_turn` runs watchlist then trades under one lock; `afterReply` awaits `loadAll()` then `highlightTickers(tickers, "ai")`; backend ordering and independence tests pass in my run (495) |
| 3 | SC3 (mock half): with `LLM_MOCK=true` and no key, PLAN.md's keyword table drives replies through the same execution path | ✓ VERIFIED | `mock.py` table order; backend mock-path tests pass |
| 4 | SC3 (real half): with a real key, `gpt-6-luna` replies through strict structured output using live portfolio context and the last 20 messages | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Present and wired (`LiteLLMClient`, `response_format()`, `reasoning_effort="low"`, `timeout=30`, `num_retries=0`, `recent_chat(limit=20)`). No live call has been observed; tests inject a fake `acompletion` |
| 5 | SC4: LLM failure, timeout or malformed output executes and stores nothing (502/504); failed message marked with Retry; no key and not mock gives 503, persistent notice, rest of app keeps working | ✓ VERIFIED | `litellm_client.py` maps timeout to `LLMTimeout` and other failures to `LLMFailed`; `apply_chat_turn` runs only after `complete()` and `plan_actions()` succeed; `chatStore.submit` latches `unavailable` on 503 |
| 6 | SC5: one reply never executes more than 10 trades or 10 watchlist changes; a second request while one is in flight is rejected cleanly (409) and never double-executes | ✓ VERIFIED | `MAX_TRADES_PER_REPLY`/`MAX_WATCHLIST_CHANGES_PER_REPLY = 10`; `ChatService._busy` guard; backend concurrency tests pass |
| 7 | The AI follows the same trading rules as manual trades (03-04 invariant) | ✓ VERIFIED | `plan_actions` runs `TradeRequest.model_validate` and `normalize_ticker`, then the same `_trade_locked` body manual trades use; equivalence tests pass |
| 8 | On a network error or 45 s timeout the store re-reads the conversation and, if the server stored the turn, replaces the echo with no failure; a stored turn is never offered for a second send, whatever the history state at send time (03-05, 03-10, CR-01) | ✓ VERIFIED (with residual WARNING, see below) | `chatStore.ts:190-214` `storedReply` matches user-then-assistant pairs in the fresh rows by `normalizeChatText` and `created_at`, excluding pairs in the send-time `held` multiset, applying the 60 s window only when `!historyReady`. `submit` builds `SentTurn` before its first `setState` (`chatStore.ts:257-267`) and passes it to `reconcile` (`:287`), which replaces the items, sets history `ready` and calls `afterReply(reply, generation, true)` (`:229-238`). Tests `chatStore.test.ts:437-502` (network error, timeout, later send, all with history `error`) and the `it.each(["idle","ready","error"])` invariant at `:563` pass. `canSend` is unchanged, so the composer stays enabled after a history error (UI-SPEC). `POST /api/chat` still sends only `{message}` (nothing under `backend/`, `lib/api` or `features` changed) |
| 9 | A reset during a pending reply bumps the generation, drops the late reply, leaves the chat empty; a reset racing a turn lands wholly before or after it | ✓ VERIFIED (literal); WARNING CR-02 (still open) | `clearChat()` bumps `generation`; `submit` returns at the `isCurrent` check; server-side single lock makes the race atomic. CR-02 (UI shows the reset state while the AI's trade sits on the fresh account) is unchanged by 03-10 and tracked open in 03-REVIEW-DISPOSITION |
| 10 | litellm pinned exactly at 1.113.4, hash-locked, none of the compromised releases (03-09) | ✓ VERIFIED | `pyproject.toml` `litellm==1.113.4`; one lock entry |
| 11 | No live billed OpenAI call from mock mode or the test suite (03-09 test-tier prohibition) | ✓ VERIFIED | Enforcement wired: `create_llm_client` checks `LLM_MOCK` before the key; `tests/conftest.py` clears the key; `smoke.py` refuses without `FINALLY_LIVE_LLM=1` |
| 12 | Judgment-tier prohibitions (03-04): no unrequested trades, no "completed" wording or reworded failures, no urgency/FOMO/guaranteed-return framing | ? UNCERTAIN (unverified-prohibition, human review recommended) | Non-authoritative: `SYSTEM_PROMPT` states all three. Live-model compliance is unobservable here. Flagged, not passed |
| 13 | A real-model smoke run output is recorded in the 03-09 SUMMARY | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `smoke.py` exists and is tested with a fake completion; 03-09-SUMMARY records the output as not provided |
| 14 | Browser-only backstops: glow on three surfaces (B1), 1280x720 no clipping (B2), header at 768/1024 (B3) | ? UNCERTAIN | `verification: backstop` truths. jsdom covers mechanics only; no browser evidence exists |
| 15 | Dev proxy does not cut a chat request at 30 s (03-08) | ✓ VERIFIED (config) | `next.config.ts` `experimental.proxyTimeout: 60_000` in the dev branch; observed behavior is a human item |

**Score:** 11/15 truths verified (2 present, behavior-unverified; 2 uncertain/flagged; 0 failed)

### Re-check of the closed gap (truth 8)

| Check | Result |
|-------|--------|
| Old defect removed | `grep` for `messages[known`, `"sent").length`, `storedTurn` in `chatStore.ts`: 0 matches |
| New matcher present and called | `export const STORED_TURN_WINDOW_MS`, `function storedReply`, called once in `reconcile` |
| Failure reproduced by the new tests | The CR-01 tests place the store in `history === "error"` (asserted in `withFailedHistory`), then drop the POST. With the old logic `known` is 0 and `messages[0]` ("hi") would be compared, so the echo would fail; the executor's RED run recorded 3 failures against HEAD before the fix |
| Own trace of the earlier failure | History `error`, N=2 older rows: `held` is empty, `historyReady` false. `storedReply` scans all pairs, finds `user("buy 1 AAPL")` + assistant at `created_at` 14:32:00, not in `held`, not earlier than `sentAt - 60 s`, returns that assistant row. Not an index lookup, so the off-by-N cannot recur |
| Same text twice | `held` is a multiset keyed by `created_at`; the earlier identical pair is consumed, the new pair stays a candidate (tests `:596`, `:608`) |
| Retry never offered for a stored turn | The reconciled path removes the echo (`localItems(s.items, echo.id)`) and never calls `fail`; the invariant test also asserts `retryChat` on the old id sends nothing |
| UI-SPEC "composer stays enabled after history error" kept | `canSend` untouched; test "sets the error state without throwing, and sending still works" passes |

### Weighing the incremental review findings (03-REVIEW.md)

| Finding | Defeats a must-have? | Assessment |
|---------|----------------------|------------|
| WR-07: history not loaded and server clock more than about 59 s behind the browser, a stored turn falls outside the 60 s window and is offered for Retry | No roadmap criterion, and not truth 8 as 03-10 scoped it (it was written with assumption A1 and threat T-03-35 accepted). It is a real residual double-execution path, but it needs a skewed clock plus a lost response plus no loaded history | WARNING. Not a gap. Hardening is cheap (fail `retryable: false` when an unheld same-text pair was rejected only by the window) |
| WR-08: when the reconcile re-read itself fails, the echo is retryable even with the history not loaded | Same: pre-existing 03-05 behavior (T-03-37) that the first verification accepted for the loaded-history case. It is the likeliest compound failure (the same endpoint failed once already) | WARNING. The header comment (`chatStore.ts:13-16`) says "never offered for a second send, whether ... failed to load", which the code does not guarantee here. Either narrow the comment or harden |
| IN-08: with history `ready` any same-text turn the page never held counts as this send, no time bound | No. Safe direction (no double execution); also shows a false glow in a rare other-tab or post-reset case | INFO |
| IN-09: normalization comment misstates U+FEFF disagreement | No. Code is correct (union applied to both sides) | INFO |

None of these turns a roadmap success criterion false, none re-opens CR-01's reported sub-case (history error, re-read succeeds, clocks in step), and all four are recorded `open` in 03-REVIEW-DISPOSITION.md for triage. They are surfaced to the developer as a decision item above, because the residual paths can still run trades twice in a compound failure, and the plan's own header promise is stronger than the code.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `frontend/lib/chat/chatStore.ts` | Index-free stored-turn match, send-time snapshot, window constant, normalization | ✓ VERIFIED | `STORED_TURN_WINDOW_MS`, `SentTurn`, `normalizeChatText`, `storedReply` present and wired into `reconcile`/`submit`; no stub, no TBD/FIXME/XXX |
| `frontend/lib/chat/chatStore.test.ts` | Reconcile tests with history in error and CHATUI-04 edges | ✓ VERIFIED | Block "after a failed history load (CR-01)" and nested "stored-turn match rules (CHATUI-04 edges)"; 64 tests pass, 3 `it.each` rows for idle/ready/error |
| `backend/app/api/chat.py`, `services/chat.py`, `services/portfolio.py`, `llm/{client,mock,schema,prompt}.py` | Chat endpoint, planning, one-lock turn, seam, mock table, strict schema, prompt | ✓ VERIFIED | Unchanged; 495 backend tests pass |
| `backend/app/llm/litellm_client.py`, `smoke.py` | Real model client, opt-in smoke | ✓ VERIFIED (code); live behavior unverified | Truths 4 and 13 |
| `backend/pyproject.toml`, `uv.lock` | exact litellm pin | ✓ VERIFIED | |
| `frontend/features/chat/*`, `chatLayoutStore.ts`, `highlightStore.ts`, `hooks/useGlow.ts`, `globals.css`, `next.config.ts` | Panel, layout, glow, dev proxy | ✓ VERIFIED (code); paint and layout unverified in a browser | Unchanged since the first verification |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `chatStore.ts` `reconcile` | `endpoints.getChat` | `getChat().catch(() => null)` then `storedReply(messages, turn)` | WIRED | `chatStore.ts:227-229` |
| `chatStore.ts` `reconcile` | `highlightStore` | `afterReply(reply, generation, true)` with the stored assistant row | WIRED | Glow derives only from the server row's actions (T-03-25); test `:941` |
| `chatStore.ts` `submit` | `reconcile` | `SentTurn` captured before the first `setState` | WIRED | `:257-267`, `:287` |
| `chatStore.ts` | `accountStore.loadAll` | refetch after an executed action | WIRED | |
| `Workstation.tsx` | `chatStore` | `loadChatHistory()` on mount | WIRED | |
| `Composer.tsx` / `ChatMessage.tsx` | `chatStore` | `sendChat` / `retryChat` | WIRED | |
| `account/actions.ts` | `chatStore.clearChat` | after `postReset` | WIRED | (CR-02 bites here, unchanged) |
| `main.py` | `api/chat.py` and `ChatService` | `include_router`, `app.state.chat_service` | WIRED | |
| `WatchlistRow` / `PositionsTable` / `Heatmap` | `useGlow` | three glow surfaces | WIRED | |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| Chat list after reconcile | `items` | `getChat()` re-read from `GET /api/chat` reading `chat_messages` | Yes, the stored rows replace the echo | ✓ FLOWING |
| Receipts | `message.actions` | `apply_chat_turn` results stored as JSON | Yes | ✓ FLOWING |
| Position row, heatmap tile, header after a reply | `accountStore` | `loadAll()` after the reply or in `reconcile` | Yes (except the CR-02 race) | ✓ FLOWING |
| Model prompt | portfolio, watchlist, last 20 messages | `get_portfolio`, `get_watchlist`, `recent_chat` | Yes | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Chat store tests | `npx vitest run lib/chat/chatStore.test.ts` (frontend/) | 64 passed | ✓ PASS |
| Chat-scoped frontend set | `npx vitest run features/chat lib/chat hooks/useGlow.test.tsx lib/ui features/Workstation.test.tsx` | 10 files, 190 passed | ✓ PASS |
| Full frontend suite (once) | `npx vitest run` | 37 files passed, 1 skipped; 583 passed, 1 skipped | ✓ PASS |
| Typecheck, lint | `npm run typecheck`; `npx eslint lib/chat` | clean, clean | ✓ PASS |
| Backend suite (once) | `.venv/bin/python -m pytest tests -q` (backend/) | 495 passed | ✓ PASS |
| Old index lookup removed | `grep -nE "messages\[known\|\"sent\"\)\.length\|storedTurn" chatStore.ts` | 0 matches | ✓ PASS |
| Scope of 03-10 | `git diff --stat 11a4e62 HEAD -- backend frontend` | only `chatStore.ts` and `chatStore.test.ts` | ✓ PASS |
| Live model | `python -m app.llm.smoke` | Not run (needs key and a billed call) | ? SKIP, human item |

### Probe Execution

No probes declared by the phase (SKIPPED). The opt-in `app.llm.smoke` module is the live check and is a human item.

### Requirements Coverage

All 14 phase IDs appear in at least one PLAN's `requirements:` and in REQUIREMENTS.md; REQUIREMENTS.md maps no other ID to Phase 3, so there are no orphans.

| Requirement | Source Plan(s) | Description | Status | Evidence |
|-------------|----------------|-------------|--------|----------|
| CHAT-01 | 03-01, 03-09 | `POST /api/chat` returns a complete JSON response in PLAN.md's shape | ? NEEDS HUMAN | Shape and mock path verified; real-model turn never observed. REQUIREMENTS.md correctly keeps it Pending |
| CHAT-02 | 03-04, 03-09 | LiteLLM exact pin, `gpt-6-luna`, strict structured output, `reasoning_effort="low"`, 30 s, no retries | ? NEEDS HUMAN | Call shape pinned by test with a fake completion; live acceptance unobserved. Pending is correct |
| CHAT-03 | 03-04 | Prompt: system prompt, portfolio context, last 20 messages with action results | ✓ SATISFIED | `prompt.py`, `ChatService.send` |
| CHAT-04 | 03-01, 03-04 | Watchlist before trades, ordered, independent, same service layer | ✓ SATISFIED | Truths 2, 7 |
| CHAT-05 | 03-01 | Messages and action results stored; history oldest first | ✓ SATISFIED | `_chat_turn_unit`, ordered by id |
| CHAT-06 | 03-04, 03-09 | Failure, timeout, malformed output: nothing executed or stored; 502/504/503 | ✓ SATISFIED (fake-client level) | Truth 5 |
| CHAT-07 | 03-01, 03-04 | Mock table, first match, same path | ✓ SATISFIED | Truth 3 |
| CHAT-08 | 03-04 | At most 10 trades and 10 watchlist changes | ✓ SATISFIED | Truth 6 |
| CHAT-09 | 03-04 | One chat request at a time | ✓ SATISFIED | Truth 6 |
| CHATUI-01 | 03-02, 03-05, 03-06, 03-07 | Docked collapsible sidebar, history on load, survives refresh | ✓ SATISFIED (layout browser-unchecked) | Truth 1 |
| CHATUI-02 | 03-05, 03-06, 03-07 | Loading indicator, Send disabled while pending | ✓ SATISFIED | Truth 1 |
| CHATUI-03 | 03-06 | Inline receipts (ticker, side, qty, fill price, status), failures with reason | ✓ SATISFIED in code; WR-04 may clip the price at 360 px (human item) | `Receipt.tsx` |
| CHATUI-04 | 03-05, 03-06, 03-08, 03-10 | Failed message with Retry; 503 persistent notice | ✓ SATISFIED. The Retry-safety gap (CR-01) is closed; WR-07/WR-08 are residual warnings | Truths 5, 8 |
| CHATUI-05 | 03-03, 03-08 | Affected row/tile glows about 1.5 s | ✓ SATISFIED in code and jsdom; paint is a human item | Truths 2, 14 |

REQUIREMENTS.md still lists CHAT-03 to CHATUI-05 as `Gaps Found` and CHAT-01/02 as `Pending`. The orchestrator should move CHAT-03 through CHATUI-05 back to the satisfied state as part of closing this phase; CHAT-01/02 stay Pending until the live smoke run.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `frontend/lib/chat/chatStore.ts` | 211, 240 | Clock window (WR-07) and failed re-read (WR-08) still offer Retry when the history was not loaded | Warning | Compound-failure double-execution path remains; header comment `:13-16` overstates the guarantee |
| `frontend/lib/chat/chatStore.ts` | 211 | No window when history is `ready` (IN-08) | Info | Safe direction; false glow possible in rare cases |
| `frontend/lib/chat/chatStore.ts` | 176-180 | Comment misstates the U+FEFF disagreement (IN-09) | Info | Misleading comment only |
| `frontend/lib/account/actions.ts` + `chatStore.ts` | 74-80 / 231 | Reset during a pending reply skips the account refetch (CR-02) | Warning | Open, unchanged by 03-10 |
| `backend/app/services/portfolio.py` | 403-407 | Actions commit separately from the turn row (WR-02) | Warning | Open |
| `frontend/lib/chat/chatStore.ts` | reconcile | Reconcile reads have no timeout (WR-01); late reply never shown (WR-06) | Warning | Open |
| `frontend/features/chat/Receipt.tsx`, `Composer.tsx` | 73; 58-64, 82-88 | `truncate` clips the fill price (WR-04); composer 2 px short (WR-03); Safari IME Enter (WR-05) | Warning | Browser-unconfirmed |

No `TBD`, `FIXME` or `XXX` markers in the phase's files. No stubs: every chat artifact is substantive and imported. No `dangerouslySetInnerHTML`.

### Human Verification Required

See the `behavior_unverified_items` and `human_verification` blocks in the frontmatter. Summary:

1. Real-model smoke run and its output pasted into 03-09-SUMMARY (closes CHAT-01, CHAT-02, truths 4 and 13).
2. Real-key, no-key and mock-mode browser walkthroughs.
3. Glow on watchlist row, position cells and heatmap tile, plus the reduced-motion variant.
4. 1280x720 7-figure clipping with the chat expanded.
5. Header at 768 px and 1024 px, drawer open and close.
6. The 504 message under `next dev`.
7. Receipt price truncation, composer growth and 503 placeholder legibility.
8. Judgment-tier prohibitions against the live model (unverified-prohibition, human review recommended).
9. First-hand confirmation of the litellm supply-chain approval.
10. A decision to accept or harden the WR-07 and WR-08 residual Retry paths.

### Gaps Summary

No gaps. The one gap from the first verification (truth 8, CR-01) is closed and is covered by tests that fail against the old logic and pass now. Nothing regressed.

The phase stays `human_needed`, not `passed`, because of evidence only a person with the key and a browser can supply (items 1 to 9), plus one developer decision (item 10). CR-02 and WR-01 to WR-08 remain `open` in 03-REVIEW-DISPOSITION.md and should be triaged (fix, defer or accept). No gap is deferred to a later phase: Phase 4 (packaging and E2E) does not cover chat retry safety.

---

_Verified: 2026-12-16T03:30:00Z_
_Verifier: Claude (gsd-verifier)_
