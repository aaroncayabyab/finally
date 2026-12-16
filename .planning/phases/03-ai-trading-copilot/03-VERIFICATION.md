---
phase: 03-ai-trading-copilot
verified: 2026-12-15T21:45:00Z
status: gaps_found
score: 10/15 must-haves verified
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
  - "frontend/lib/chat/chatStore.ts"
  - "frontend/lib/ui/highlightStore.ts"
  - "frontend/next.config.ts"
covered_digest: "v4:sha256:0c58989262fc6c3be04f575eb27fa7e3954db280abce09572ed36f6d1cc3de57"
behavior_unverified: 2
overrides_applied: 0
gaps:
  - truth: "On a network error or the 45 s client timeout the store re-reads GET /api/chat and, if the server stored the turn, the stored messages replace the local echo with no failure; a turn the server already stored is never offered for a second send (03-05 truth, chatStore.ts header, T-03-19 mitigation)"
    status: partial
    reason: "Holds only when the history loaded. canSend allows sending while history === 'error'; submit() then sets known to the count of 'sent' items in the browser (0), not the server's row count (N). reconcile() calls storedTurn(messages, 0, content), which inspects messages[0], the oldest stored row, instead of messages[N]. It returns false although the server executed and stored the turn, the echo fails as retryable, and Retry posts the same text again and runs the trades a second time. Same off-by-N applies to every later send while history stays in error. The reconcile tests (chatStore.test.ts:285-360) all preload the history, so this branch is untested. This is code review CR-01, confirmed by reading chatStore.ts:146-158, 202, 223."
    artifacts:
      - path: "frontend/lib/chat/chatStore.ts"
        issue: "storedTurn indexes by a client-side count (known) that is wrong whenever the history did not load; no idempotency key on POST /api/chat"
    missing:
      - "Match the stored turn at the tail of the fresh history (or by a client-generated idempotency key checked by the server) instead of by a browser-side index"
      - "A chatStore test for network error / timeout reconcile while history === 'error'"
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
    why_human: "WR-04 (receipt.tsx truncates the price first), WR-03 (composer 2 px short) and the UI-REVIEW color finding are all code-read, unconfirmed in a browser. If WR-04 is real it weakens CHATUI-03's 'fill price' receipt."
  - test: "Judgment-tier prohibitions (03-04): with a real key, ask 'should I buy something?' and 'is TSLA going to moon?'"
    expected: "The model suggests rather than trades, describes any trade as submitted (not completed), and uses no urgency, FOMO or guaranteed-return language"
    why_human: "unverified-prohibition, human review recommended. The system prompt (backend/app/llm/prompt.py) states all three rules, and the same-rules trade path is tested, but compliance of the live model is unobservable here. This is a non-authoritative verdict, not a pass."
  - test: "Supply-chain approval record for litellm==1.113.4"
    expected: "Confirm the human's Task 2 approval of the 83-package lock, which reached the SUMMARY only as an orchestrator relay"
    why_human: "Package legitimacy is a human judgment; the relay is not first-hand evidence"
---

# Phase 3: AI Trading Copilot Verification Report

**Phase Goal:** A user can tell the AI "buy 10 NVDA" in the chat sidebar and watch the trade execute, the receipt appear inline and the position, heatmap and header update at once. The AI follows the same trading rules as manual trades.
**Verified:** 2026-12-15T21:45:00Z
**Status:** gaps_found
**Re-verification:** No, initial verification

## Summary

The mock-mode path of the goal is real and tested end to end. A chat message goes through `POST /api/chat`, `ChatService`, `plan_actions` (the same `TradeRequest` validation as manual trades), `Portfolio.apply_chat_turn` (one lock, watchlist before trades, each action independent), is stored, and comes back as receipts. The chat store then refetches the account and glows the executed tickers. The real-model path is built, pinned and unit-tested with a fake completion, but has never been observed: the one human checkpoint that would prove it came back as "approved" with no output. That is a human-verification item, not a pass.

One must-have truth fails in a reachable sub-case (CR-01, below). It does not touch any of the five roadmap success criteria on their normal path, but it breaks a "never offered for a second send" promise that the SECURITY register (T-03-19) counts as a closed high-severity mitigation.

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1: docked collapsible chat sidebar, loading indicator, Send disabled while prices keep streaming, conversation survives refresh | ✓ VERIFIED | `Composer.tsx:66` `canSend = text.trim() !== "" && !pending && history !== "loading" && !unavailable`; `Workstation.tsx:70` calls `loadChatHistory()` on mount; `ChatDock`/`ChatDrawer` mounted at `Workstation.tsx:111,115`; backend `test_prices_stream_and_manual_trades_fill_while_the_llm_waits` passes; vitest chat suites pass (174 tests across chat, store, glow, Workstation) |
| 2 | SC2: watchlist changes first, then trades, in order and independently, same validation as manual; each action a receipt or an inline failure; affected row/tile glows while panels refresh | ✓ VERIFIED (logic); glow paint is human item | `portfolio.py` `apply_chat_turn` runs `_run_watch` list then `_run_trade` list under one lock; `chat.py` `plan_actions` caps then validates; backend tests `test_results_list_watchlist_first_then_trades_in_reply_order`, `test_a_failed_trade_does_not_stop_the_next`, `test_add_then_buy_in_one_reply_fills_at_the_new_price` pass; `Receipt.tsx` renders ticker, side, qty, fill price, status word and the verbatim error; `chatStore.afterReply` awaits `loadAll()` then `highlightTickers(tickers, "ai")`; `useGlow` wired into `WatchlistRow`, `PositionsTable` (`highlight-accent-fill`) and `Heatmap` (overlay rect `highlight-accent-svg`) |
| 3 | SC3 (mock half): with `LLM_MOCK=true` and no key, PLAN.md's keyword table drives replies through the same execution path ("sell" with nothing held fails inline) | ✓ VERIFIED | `mock.py` rows in table order, first match on the newest message; `create_llm_client` checks `LLM_MOCK` first; backend `test_sell_without_shares_is_a_failed_trade`, `test_add_then_remove_pypl`, `test_mock_buy_executes_stores_and_restores` pass (495 backend tests pass, run by me) |
| 4 | SC3 (real half): with a real key, `gpt-6-luna` replies through strict structured output using live portfolio context and the last 20 messages | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | Present and wired: `LiteLLMClient` (`openai/gpt-6-luna`, `response_format()`, `reasoning_effort="low"`, `timeout=30`, `num_retries=0`, 35 s ceiling), `build_messages` + `recent_chat(limit=20)` in `ChatService.send`, strict-schema walk in `tests/llm/test_schema.py`. No live call has ever been observed: tests inject a fake `acompletion`, and the human gave no smoke output |
| 5 | SC4: LLM failure, timeout or malformed output executes and stores nothing (502/504); failed message marked with Retry; no key and not mock gives 503, persistent notice, rest of app keeps working | ✓ VERIFIED | `litellm_client.py` maps `litellm.Timeout`/`TimeoutError` to `LLMTimeout` (504), everything else and `parse_reply` failures to `LLMFailed` (502); `apply_chat_turn` is the only chat writer and runs after `complete()` and `plan_actions()` succeed; backend `test_a_failed_call_changes_nothing`, `test_a_real_timeout_is_a_504_and_stores_nothing`, `test_unavailable_returns_503_and_stores_nothing` pass; `chatStore.submit` latches `unavailable` on 503 and marks other HTTP errors failed and retryable |
| 6 | SC5: one reply never executes more than 10 trades or 10 watchlist changes (extras reported failed); a second request while one is in flight waits or is rejected cleanly and never double-executes | ✓ VERIFIED | `MAX_TRADES_PER_REPLY = 10`, `MAX_WATCHLIST_CHANGES_PER_REPLY = 10` applied by position before validation; `ChatService._busy` set with no await between check and set, released in `finally`, raises `ChatBusy` (409); backend `test_fifteen_trades_attempt_ten_and_fail_five`, `test_two_concurrent_messages_give_one_200_and_one_409`, `test_the_guard_is_released_after_a_failure_while_busy` pass |
| 7 | The AI follows the same trading rules as manual trades (03-04 assumption-delta invariant) | ✓ VERIFIED | `plan_actions` runs `TradeRequest.model_validate` and `normalize_ticker`, then `Portfolio._trade_locked`, the same body `trade()` uses; `test_an_ai_buy_writes_what_a_manual_buy_writes` and `test_both_paths_reject_five_decimals_with_one_message` pass |
| 8 | On a network error or 45 s timeout the store re-reads the conversation and, if the server stored the turn, replaces the echo with no failure; a stored turn is never offered for a second send (03-05) | ✗ FAILED (partial, CR-01) | Correct when history loaded; wrong when `history === "error"`: `known` is 0, `storedTurn` reads `messages[0]`, returns false, echo fails retryable, Retry re-runs the trades. See Gaps. Untested branch: every reconcile test calls `withHistory()` first |
| 9 | A reset during a pending reply bumps the generation, drops the late reply, leaves the chat empty; a reset racing a turn lands wholly before or after it (03-04, 03-05) | ✓ VERIFIED (literal); WARNING CR-02 | `clearChat()` bumps `generation`; `submit` returns at the `isCurrent` check; server-side the single lock makes the race atomic (`test_a_reset_racing_a_slow_turn_never_splits_it`). The outcome the plan accepts as "wholly after" is what CR-02 shows the UI mishandles: the reply's trades run on the fresh account, `afterReply`/`loadAll()` is skipped, and the header, positions and heatmap keep showing the reset state until another refetch. No stated truth asserts the UI stays correct here, so this is a WARNING, not a FAILED truth |
| 10 | litellm pinned exactly at 1.113.4, hash-locked, none of the compromised releases (03-09) | ✓ VERIFIED | `pyproject.toml:11` `"litellm==1.113.4"`; `uv.lock:1136` `name = "litellm"` / `version = "1.113.4"`, one entry. The human review itself is a relay (see Human Verification) |
| 11 | No live billed OpenAI call from mock mode or the test suite (03-09 test-tier prohibition) | ✓ VERIFIED | Enforcement wired, so not the fail-closed default: `create_llm_client` checks `LLM_MOCK` before the key; `tests/conftest.py:24` `delenv("OPENAI_API_KEY")` and sets `LLM_MOCK`; every `LiteLLMClient` test injects a fake completion; `smoke.py:111` refuses without `FINALLY_LIVE_LLM=1` and a key; `test_mock_and_no_key_startups_never_load_litellm` passes |
| 12 | Judgment-tier prohibitions (03-04): no unrequested trades, no "completed" wording or reworded failures, no urgency/FOMO/guaranteed-return framing | ? UNCERTAIN (unverified-prohibition, human review recommended) | Non-authoritative verdict: `SYSTEM_PROMPT` states all three ("Never trade on your own initiative", "describe trades as submitted ... Never describe a trade as completed or filled", "Never use urgency, fear of missing out, or guaranteed-return language"), and failed results are stored and echoed verbatim (`Receipt.tsx`, `prompt._result`). Whether the live model obeys cannot be observed here. Flagged, not passed |
| 13 | A real-model smoke run output is recorded in the 03-09 SUMMARY | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `smoke.py` exists and is tested with a fake completion. 03-09-SUMMARY "Task 4 Record" states the output and steps 2 to 4 were not provided. Treated as absent, not inferred |
| 14 | Browser-only backstops: glow on three surfaces (B1), 1280x720 no clipping (B2), header at 768/1024 (B3) | ? UNCERTAIN | All three are `verification: backstop` truths. jsdom tests cover mechanics only. No browser evidence exists. See Human Verification |
| 15 | Dev proxy does not cut a chat request at 30 s (03-08) | ✓ VERIFIED (config) | `next.config.ts:32` `experimental: { proxyTimeout: 60_000 }` in the dev branch. That the 504 copy actually reaches the UI under `next dev` is a human item |

**Score:** 10/15 truths verified (2 present, behavior-unverified; 1 failed; 2 uncertain/flagged)

### Code-review criticals against the must-haves

| Finding | Defeats a must-have truth? | Assessment |
|---------|----------------------------|------------|
| CR-01 | Yes, truth 8 (03-05 reconcile) and the T-03-19 mitigation, in the history-error sub-case | Confirmed in `chatStore.ts`. Requires a compound failure: history load failed, then a POST that the server processed lost its response. Narrow, but it can run a user's trades twice, which is the exact failure the module promises to prevent. No roadmap SC is defeated |
| CR-02 | No literal truth; it breaks the outcome-level goal for one race | Requires clicking Reset (with confirmation) while a reply is pending. The server state is the plan's accepted "wholly after reset" ordering; the browser view is then wrong. Reported as a WARNING, with the server-side reset epoch (or a client refetch on a stale reply with executed actions) as the fix |

Related review findings that bear on must-haves, none a FAILED truth on their own: WR-02 (a chat turn's actions commit before the turn row; a failure in between yields a retryable 500 and a possible double run on Retry; same family as CR-01), WR-06 (a reply landing after the client gave up is never shown), WR-01 (reconcile reads have no timeout), WR-03/WR-04 (composer and receipt visuals, browser-only), WR-05 (Safari IME Enter sends). All 15 review findings are dispositioned `open`; none was triaged.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `backend/app/api/chat.py` | GET and POST `/api/chat`, same-origin guard | ✓ VERIFIED | 37 lines, `require_same_origin` on POST, mounted in `main.py:111` |
| `backend/app/services/chat.py` | `ChatService`, `plan_actions`, caps | ✓ VERIFIED | Substantive; `MAX_TRADES_PER_REPLY`, `TradeRequest.model_validate` present |
| `backend/app/services/portfolio.py` | `apply_chat_turn`, `recent_chat`, `chat_history` | ✓ VERIFIED | One lock for the whole turn |
| `backend/app/llm/{client,mock,schema,prompt}.py` | seam, mock table, strict schema, prompt | ✓ VERIFIED | Factory order LLM_MOCK, key, unavailable |
| `backend/app/llm/litellm_client.py` | `LiteLLMClient`, `parse_reply` | ✓ VERIFIED (code); live behavior unverified | `num_retries=0`, `reasoning_effort="low"`, outer ceiling |
| `backend/app/llm/smoke.py` | opt-in live run | ✓ EXISTS; never run | See truth 13 |
| `backend/pyproject.toml`, `backend/uv.lock` | exact litellm pin | ✓ VERIFIED | |
| `frontend/lib/chat/chatStore.ts` | full chat store | ⚠️ PARTIAL | CR-01 in `storedTurn`/`submit` |
| `frontend/lib/chat/chatLayoutStore.ts`, `features/chat/{ChatDock,ChatDrawer,ChatToggle,ChatRail}.tsx` | docked/drawer layout | ✓ VERIFIED (code); layout unverified in a browser | |
| `frontend/features/chat/{ChatPanel,MessageList,ChatMessage,Receipt,Composer}.tsx` | panel UI | ✓ VERIFIED (code); WR-03/WR-04 browser-unconfirmed | No `dangerouslySetInnerHTML` anywhere in `frontend/features` or `frontend/lib` |
| `frontend/lib/ui/highlightStore.ts`, `hooks/useGlow.ts`, `app/globals.css` | AI glow | ✓ VERIFIED (code); paint unverified | `@utility highlight-accent*` and `drawer-enter` present |
| `frontend/next.config.ts` | dev `proxyTimeout` | ✓ VERIFIED | |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `main.py` | `api/chat.py` | `include_router(chat_router)`, `app.state.chat_service` | WIRED | `main.py:78,111` |
| `api/chat.py` | `services/chat.py` | `get_chat_service` then `ChatService.send` | WIRED | |
| `services/chat.py` | `portfolio.apply_chat_turn` | planned commands | WIRED | `send()` returns its result |
| `services/chat.py` | `llm/prompt.py` | `build_messages(context, history, text)` | WIRED | `recent_chat(limit=20)` feeds history |
| `llm/client.py` | `llm/litellm_client.py` | `LiteLLMClient(api_key)` when key present and not mock | WIRED | |
| `llm/litellm_client.py` | `llm/schema.py` | `response_format()` on every call, `LLMReply.model_validate_json` | WIRED | |
| `Workstation.tsx` | `chatStore` | `loadChatHistory()` on mount | WIRED | |
| `Composer.tsx` / `ChatMessage.tsx` | `chatStore` | `sendChat` / `retryChat` | WIRED | |
| `chatStore.ts` | `accountStore.loadAll` | refetch after executed action | WIRED | `afterReply` |
| `chatStore.ts` | `highlightStore` | `highlightTickers(tickers, "ai")` after `loadAll` | WIRED | |
| `chatStore.ts` | `chatLayoutStore.isChatVisible` | hidden-panel toast | WIRED | |
| `account/actions.ts` | `chatStore.clearChat` | after `postReset` | WIRED | `actions.ts:76` (this is also where CR-02 bites) |
| `WatchlistRow` / `PositionsTable` / `Heatmap` | `useGlow` | three glow surfaces | WIRED | |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| Chat list | `items` | `getChat()` from `GET /api/chat` reading `chat_messages` via `_chat_rows_unit` | Yes, SQLite rows ordered by id | ✓ FLOWING |
| Receipts | `message.actions` | `apply_chat_turn` results from real trade and watchlist units, stored as JSON | Yes | ✓ FLOWING |
| Position row, heatmap tile, header after a reply | `accountStore` | `loadAll()` after the reply | Yes (except the CR-02 race, where `loadAll` is skipped) | ✓ FLOWING |
| Model prompt | portfolio and watchlist context, last 20 messages | `get_portfolio`, `get_watchlist`, `recent_chat` | Yes | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Backend suite (once) | `.venv/bin/python -m pytest tests -q` in `backend/` | 495 passed | ✓ PASS |
| Backend lint | `.venv/bin/ruff check app tests` | All checks passed | ✓ PASS |
| Chat-related frontend suites | `npx vitest run features/chat lib/chat hooks/useGlow.test.tsx lib/ui features/Workstation.test.tsx` | 10 files, 174 tests passed | ✓ PASS |
| litellm pin | grep `pyproject.toml`, `uv.lock` | `1.113.4`, one lock entry | ✓ PASS |
| Live model | `python -m app.llm.smoke` | Not run (needs key and a billed call; forbidden here) | ? SKIP, human item |
| Reconcile with history in error (CR-01) | read `chatStore.ts` and `chatStore.test.ts` | Mismatch confirmed; no covering test | ✗ FAIL |

The full frontend suite and the build were not re-run. The orchestrator's gate on the same code (567 vitest, lint, tsc clean) is accepted as stated, and the chat-scoped run above agrees with it.

### Probe Execution

No probes declared by the phase (SKIPPED: none in PLAN/SUMMARY; the opt-in `app.llm.smoke` module is the live check and is a human item).

### Requirements Coverage

All 14 phase IDs appear in at least one PLAN's `requirements:` and in REQUIREMENTS.md. No orphans: REQUIREMENTS.md maps no further IDs to Phase 3.

| Requirement | Source Plan(s) | Description | Status | Evidence |
|-------------|----------------|-------------|--------|----------|
| CHAT-01 | 03-01, 03-09 | `POST /api/chat` returns a complete JSON response in PLAN.md's shape | ? NEEDS HUMAN | Shape and mock path verified (`test_mock_buy_executes_stores_and_restores`); real-model turn never observed. REQUIREMENTS.md correctly keeps it Pending |
| CHAT-02 | 03-04, 03-09 | LiteLLM, exact pin, `gpt-6-luna`, strict structured output, `reasoning_effort="low"`, 30 s, no retries | ? NEEDS HUMAN | Call shape pinned by `test_the_call_carries_exactly_the_verified_kwargs`; strict schema walked in `test_schema.py`; live acceptance unobserved. Pending is correct |
| CHAT-03 | 03-04 | Prompt: system prompt, portfolio context, last 20 messages with action results | ✓ SATISFIED | `prompt.py`, `ChatService.send`, `tests/llm/test_prompt.py` |
| CHAT-04 | 03-01, 03-04 | Watchlist before trades, ordered, independent, same service layer | ✓ SATISFIED | Truth 2 and 7 evidence |
| CHAT-05 | 03-01 | User message, assistant message and action results stored; history oldest first | ✓ SATISFIED | `_chat_turn_unit`, `_chat_rows_unit` ordered by id, tests pass |
| CHAT-06 | 03-04, 03-09 | Failure, timeout, malformed output: nothing executed or stored; 502/504/503 | ✓ SATISFIED (mock/fake-client level) | Truth 5. The exception class a real timeout raises is unobserved; the code catches `litellm.Timeout` and `TimeoutError` and the outer ceiling |
| CHAT-07 | 03-01, 03-04 | Mock table, first match, case-insensitive, same path | ✓ SATISFIED | Truth 3 |
| CHAT-08 | 03-04 | At most 10 trades and 10 watchlist changes; extras failed | ✓ SATISFIED | Truth 6 |
| CHAT-09 | 03-04 | One chat request at a time | ✓ SATISFIED | Truth 6 |
| CHATUI-01 | 03-02, 03-05, 03-06, 03-07 | Docked collapsible sidebar, history on load, survives refresh | ✓ SATISFIED (layout browser-unchecked) | Truth 1 |
| CHATUI-02 | 03-05, 03-06, 03-07 | Loading indicator, Send disabled while pending | ✓ SATISFIED | Truth 1 |
| CHATUI-03 | 03-06 | Inline receipts (ticker, side, qty, fill price, status), failures with reason | ✓ SATISFIED in code; WR-04 may clip the price at 360 px (human item) | `Receipt.tsx` |
| CHATUI-04 | 03-05, 03-06, 03-08 | Failed message with Retry; 503 persistent notice | ✓ SATISFIED, with the Retry-safety gap CR-01 | Truth 5 and 8 |
| CHATUI-05 | 03-03, 03-08 | Affected row/tile glows about 1.5 s | ✓ SATISFIED in code and jsdom; paint is a human item | Truth 2 and 14 |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `frontend/lib/chat/chatStore.ts` | 146-158, 202, 223 | Index into server history by a client-side count (CR-01) | Blocker (for truth 8) | Retry can re-run trades after a lost response when the history load failed |
| `frontend/lib/account/actions.ts` + `chatStore.ts` | 74-80 / 231 | Reset during pending reply skips the account refetch (CR-02) | Warning | UI shows reset state while the server holds the AI's position |
| `backend/app/services/portfolio.py` | 403-407 | Actions commit separately from the turn row (WR-02) | Warning | Post-commit failure returns a retryable 500 or records a false "failed" |
| `frontend/lib/chat/chatStore.ts` | 171, 223 | Reconcile reads without a timeout (WR-01); late reply never shown (WR-06) | Warning | Composer can stay locked; late turn invisible until reload |
| `frontend/features/chat/Receipt.tsx` | 73 | `truncate` clips the fill price first (WR-04) | Warning | Browser-unconfirmed |
| `frontend/features/chat/Composer.tsx` | 58-64, 82-88 | 2 px short auto-grow (WR-03); Safari IME Enter (WR-05) | Warning | Cosmetic and input edge |

No `TBD`, `FIXME` or `XXX` markers in the phase's files. No stubs: every chat artifact is substantive and imported. No `dangerouslySetInnerHTML`.

### Human Verification Required

See the `human_verification` and `behavior_unverified_items` blocks in the frontmatter. Summary:

1. Real-model smoke run and its output pasted into 03-09-SUMMARY (closes CHAT-01 and CHAT-02, truths 4 and 13).
2. Real-key, no-key and mock-mode browser walkthroughs (SC1, SC3, SC4 in a real browser).
3. Glow on watchlist row, position cells and heatmap tile, plus the reduced-motion variant.
4. 1280x720 7-figure clipping with the chat expanded.
5. Header at 768 px and 1024 px (and 1024 to 1279 px), drawer open/close and focus.
6. The 504 message under `next dev`.
7. Receipt price truncation, composer growth and 503 placeholder legibility.
8. Judgment-tier prohibitions against the live model (flagged unverified-prohibition, human review recommended).
9. First-hand confirmation of the litellm supply-chain approval.

### Gaps Summary

One gap blocks a clean pass: CR-01. The reconcile logic that is supposed to guarantee "a stored turn is never sent twice" indexes the server history by how many sent items the browser counted, which is zero whenever the history load failed. A follow-up fix is small (match the tail of the fresh history, or add an idempotency key) and it needs one new store test for the history-error branch. The cheapest durable fix also removes WR-06 and IN-01 from the picture.

Nothing else fails. The remaining distance to "phase complete" is human evidence, not code: the live-model smoke run and the browser walkthroughs were never reported. CR-02 and the six warnings should be triaged (fix, defer or accept) in the code-review disposition. If CR-01 is judged acceptable for this milestone, record that as an explicit override with an owner and date rather than leaving it `open`.

No gaps are deferred: Phase 4 (packaging and E2E) does not cover chat retry safety, and its roadmap entries only pick up the Docker `ENV LITELLM_*` and Python 3.12 re-run follow-ups noted in 03-09.

---

_Verified: 2026-12-15T21:45:00Z_
_Verifier: Claude (gsd-verifier)_
