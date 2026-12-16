---
phase: 03-ai-trading-copilot
plan: 04
subsystem: api
tags: [fastapi, pydantic, chat, llm, structured-outputs, asyncio, prompt]

requires:
  - phase: 03-ai-trading-copilot
    provides: "03-01 seam: ChatService, plan_actions, Portfolio.apply_chat_turn / recent_chat, MockLLMClient, UnavailableLLMClient, create_llm_client, LLMReply, chat error classes"
provides:
  - "app/llm/prompt.py: SYSTEM_PROMPT and build_messages(context, history, text), re-exported from app.llm"
  - "response_format() strict json_schema (name finally_reply) built from LLMReply.model_json_schema(), exported from app.llm"
  - "ChatService.send sends the full prompt: system prompt, portfolio + watchlist JSON, recent_chat(limit=20) with action results, new message last"
  - "MAX_TRADES_PER_REPLY, MAX_WATCHLIST_CHANGES_PER_REPLY, TRADE_CAP_ERROR, WATCHLIST_CAP_ERROR; plan_actions caps each list by position before validation"
  - "Portfolio.trade docstring rewritten to match STATE.md D-3 (pending todo closed)"
  - "Unit tests of the 03-01 mock table and client factory; failure, single-flight, live-stream and reset-race tests"
affects: [03-09 LiteLLM client (uses response_format and build_messages), 03 frontend chat panel (409/502/504 details, cap errors inline), 04 Playwright chat E2E]

actuals:
  tokens: 13659
  tasks: 3
  commits: 6

plan_head_before: 4e6aafb232819bd9336dbf511400a3a0a1b513f3
plan_head_after: 82b86768859749737201645578d389b3e5b1ed56

tech-stack:
  added: []
  patterns:
    - "Prompt built from plain mappings (PortfolioView.to_dict() and get_watchlist()), so app/llm imports nothing from app.services"
    - "Past action results rendered into assistant history as 'Action results: ...' phrases, watchlist first, so the model sees failures"
    - "Caps applied by slicing before validation; overflow items become pre-failed result dicts that apply_chat_turn appends verbatim"
    - "Slow fake LLM clients gate on an asyncio.Event set by the test, never time.sleep"

key-files:
  created:
    - backend/app/llm/prompt.py
    - backend/tests/llm/__init__.py
    - backend/tests/llm/test_client.py
    - backend/tests/llm/test_prompt.py
    - backend/tests/llm/test_schema.py
    - backend/tests/api/test_chat_execution.py
    - backend/tests/api/test_chat_failures.py
  modified:
    - backend/app/llm/__init__.py
    - backend/app/llm/schema.py
    - backend/app/services/chat.py
    - backend/app/services/portfolio.py

key-decisions:
  - "The context message is 'Current portfolio (JSON):' plus compact JSON of cash_balance, total_value, unrealized_pnl, positions (ticker, quantity, avg_cost, current_price, unrealized_pnl, unrealized_pnl_percent) and watchlist (ticker, price, change_percent at 2 dp); market_value and previous_price are left out as the plan lists"
  - "change_percent is null when price or reference_price is missing or the reference is 0"
  - "An executed action with no price renders as '<head> executed'; trade prices render as $1,234.56"
  - "Items past a cap are pre-failed without validation, echoing the ticker stripped/uppercased/cut to 12 and the quantity only when finite (same echo helpers as validation failures)"
  - "The 'null means no price yet' note lives in SYSTEM_PROMPT, so the context message stays pure JSON after its prefix"

patterns-established:
  - "RED tests reference not-yet-existing names through the module (app.llm.build_messages, chat_module.MAX_TRADES_PER_REPLY) so RED fails in the test body, not at collection"

requirements-completed: [CHAT-02, CHAT-03, CHAT-04, CHAT-06, CHAT-07, CHAT-08, CHAT-09]

coverage:
  - id: D1
    description: "Every LLM call gets the system prompt, the portfolio/watchlist context JSON, the 20 newest stored rows oldest first with action results, then the new message last"
    requirement: CHAT-03
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_prompt.py#test_messages_are_system_context_history_then_the_new_message"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_prompt.py#test_context_holds_the_portfolio_and_watchlist"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_prompt.py#test_action_results_follow_the_assistant_text_watchlist_first"
        status: pass
      - kind: integration
        ref: "backend/tests/llm/test_prompt.py#test_the_client_gets_the_20_newest_rows_oldest_first"
        status: pass
    human_judgment: false
  - id: D2
    description: "Mock table rows, first match wins, newest message only, fresh reply objects; create_llm_client env handling, log line without the key, 503 detail"
    requirement: CHAT-07
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_client.py#test_each_row_maps_to_its_reply"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_client.py#test_only_the_newest_message_is_read"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_client.py#test_any_other_value_leaves_chat_unavailable"
        status: pass
    human_judgment: false
  - id: D3
    description: "At most 10 trades and 10 watchlist changes executed per reply; overflow returned and stored as failed with the cap text; invalid items inside the cap use a slot"
    requirement: CHAT-08
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_fifteen_trades_attempt_ten_and_fail_five"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_twelve_watchlist_changes_attempt_ten_and_fail_two"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_an_invalid_item_inside_the_cap_still_uses_a_slot"
        status: pass
    human_judgment: false
  - id: D4
    description: "Watchlist first, then trades, each in reply order and independent; add-then-buy fills; AI buy and manual buy write identical rows (D-3)"
    requirement: CHAT-04
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_results_list_watchlist_first_then_trades_in_reply_order"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_add_then_buy_in_one_reply_fills_at_the_new_price"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_execution.py#test_an_ai_buy_writes_what_a_manual_buy_writes"
        status: pass
    human_judgment: false
  - id: D5
    description: "502/504/503 from the client change nothing (chat, trades, positions, cash, watchlist); the stream and manual trades stay live during a slow call; reset never splits a turn"
    requirement: CHAT-06
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_a_failed_call_changes_nothing"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_prices_stream_and_manual_trades_fill_while_the_llm_waits"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_a_reset_during_the_turn_wipes_the_whole_turn"
        status: pass
    human_judgment: false
  - id: D6
    description: "Concurrent POST /api/chat gives one 200 and one 409 with exactly one trade, also in mock mode; the guard is released after success and failure"
    requirement: CHAT-09
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_two_concurrent_messages_give_one_200_and_one_409"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_the_guard_also_holds_in_mock_mode"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat_failures.py#test_the_guard_is_released_after_a_failure_while_busy"
        status: pass
    human_judgment: false
  - id: D7
    description: "response_format() strict schema from LLMReply passes the OpenAI strict-rules walk; LLMReply parsing rejects missing/extra keys and keeps order"
    requirement: CHAT-02
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_schema.py#test_reply_schema_meets_openai_strict_rules"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_schema.py#test_an_extra_key_is_rejected"
        status: pass
    human_judgment: false
  - id: D8
    description: "System prompt wording keeps the three prohibitions: trades only on request or agreement, trades described as submitted with failures shown verbatim, no urgency/FOMO/guaranteed-return framing"
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_prompt.py#test_system_prompt_states_each_rule"
        status: pass
    human_judgment: true
    rationale: "The tests prove the rules are written into SYSTEM_PROMPT; whether a real model follows them is a judgment call checked by plan 03-09's real-model smoke run"

duration: 7min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 04: Chat Contract (Prompt, Caps, Failures, Strict Schema) Summary

**Every chat call now sends the FinAlly system prompt, the live portfolio and watchlist as JSON, and the 20 newest messages with their action results. Each reply executes at most 10 trades and 10 watchlist changes, in order and independently. LLM failures store nothing, a second message in flight gets 409, and `response_format()` builds the strict OpenAI schema from `LLMReply`. All of it is proven against fake clients with no network.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-16T01:08:39Z
- **Completed:** 2026-12-16T01:15:23Z
- **Tasks:** 3 (each RED then GREEN)
- **Files modified:** 11 (7 created, 4 modified)

## Accomplishments

- `app/llm/prompt.py`: `SYSTEM_PROMPT` covers the PLAN.md §9 guidance, the caps, the value rules and the three prohibitions. `build_messages` returns, in order, the system prompt, the context JSON, the history (assistant rows end with `Action results: add PYPL executed; buy 10 NVDA executed at $812.40; sell 1 AAPL failed: Insufficient shares`) and the new message.
- `ChatService.send` reads `get_portfolio()`, `get_watchlist()` and `recent_chat(limit=20)` after `ensure_available()`, and never logs the prompt.
- `plan_actions` slices each list at its cap before validation. Items past the cap fail with `Not executed: at most 10 trades per reply` or `Not executed: at most 10 watchlist changes per reply`, and the list order is kept.
- `response_format()` in `app/llm/schema.py` returns `{"type": "json_schema", "json_schema": {"name": "finally_reply", "strict": True, "schema": LLMReply.model_json_schema()}}`, and the strict-rules walk passes.
- The `Portfolio.trade` docstring now says every caller passes `TradeRequest`-validated input (D-3). The STATE.md pending todo is closed. No behavior changed.
- 56 new test functions (101 collected cases) in five test modules plus the `tests/llm` package marker. The full suite passes: 453 tests, with ruff clean.

## Task Commits

1. **Task 1: Prompt with portfolio context and last 20 messages, LLM seam unit tests**
   - `6d11a00` test(03-04): add failing tests for chat prompt and LLM seam (RED)
   - `ed8c912` feat(03-04): send full prompt with portfolio context and last 20 messages (GREEN)
2. **Task 2: Caps, ordered and independent execution, D-3 invariant**
   - `e89f535` test(03-04): add failing tests for per-reply caps and ordered execution (RED)
   - `5b3c76c` feat(03-04): cap actions at 10 per list per reply (GREEN)
3. **Task 3: Nothing stored on failure, single flight, live stream, strict schema**
   - `5b08ee3` test(03-04): add failing tests for strict schema and chat failure semantics (RED)
   - `82b8676` feat(03-04): build strict response_format from LLMReply (GREEN)

No REFACTOR commits were needed.

## TDD Evidence

- **Task 1 RED:** 38 of 60 tests failed. The target, `test_action_results_follow_the_assistant_text_watchlist_first`, failed in its body with `AttributeError: module 'app.llm' has no attribute 'build_messages'`. The classifier returned `RED_EVIDENCE_OK`. Semantic check: the failure is the missing prompt API the task adds, not a collection or fixture fault. The 22 `test_client.py` cases passed in RED, as the plan expected, because they cover 03-01 code. No defect was found.
- **Task 2 RED:** the 5 cap tests failed. The target, `test_fifteen_trades_attempt_ten_and_fail_five`, failed on its assertion (`At index 10 diff: 'executed' != 'failed'`), so all 15 trades had executed. The classifier returned `RED_EVIDENCE_OK`. The order, independence, validation and D-3 invariant tests passed in RED, because 03-01 already provided that behavior. They now guard it.
- **Task 3 RED:** the 4 `response_format` tests failed. The target, `test_reply_schema_meets_openai_strict_rules`, failed in its body with an `AttributeError` for `response_format`. The classifier returned `RED_EVIDENCE_OK`. All 12 `test_chat_failures.py` tests passed in RED, and in 5 further runs: the 03-01 `ChatService` already cleared `_busy` in `finally` and stored only through `apply_chat_turn`. Nothing needed fixing.

## Files Created/Modified

- `backend/app/llm/prompt.py`: `SYSTEM_PROMPT`, `build_messages`, with private helpers `_context`, `_change_percent`, `_qty`, `_result` and `_action_line`.
- `backend/app/llm/schema.py`: adds `response_format()`.
- `backend/app/llm/__init__.py`: re-exports `SYSTEM_PROMPT`, `build_messages` and `response_format`.
- `backend/app/services/chat.py`: the four cap constants, the capping in `plan_actions` (with `_failed_watch`, `_failed_trade` and `_echo_quantity` helpers), and the full-context `send`.
- `backend/app/services/portfolio.py`: the `Portfolio.trade` docstring only (D-3).
- `backend/tests/llm/test_client.py`: the mock table and `create_llm_client`.
- `backend/tests/llm/test_prompt.py`: prompt order, system prompt rules, context JSON, history rendering, and 25 stored rows reaching the client as rows 6 to 25.
- `backend/tests/llm/test_schema.py`: the strict-rules walk and parsing edges.
- `backend/tests/api/test_chat_execution.py`: caps, order, independence, adjacency, validation errors and the D-3 invariant.
- `backend/tests/api/test_chat_failures.py`: 502, 503 and 504 store nothing; 409 single flight; SSE and manual trades during a slow call; three reset-race tests.

## Decisions Made

See `key-decisions` in the frontmatter. In short:

- The context JSON holds exactly the fields the plan lists.
- `change_percent` is null when it cannot be computed.
- The note that null means no price yet lives in the system prompt, so the context message stays pure JSON after its prefix.

## Deviations from Plan

None. The plan executed exactly as written. No defect was found in `app/llm/mock.py`, `app/llm/client.py` or `ChatService`.

## Issues Encountered

- A RED test that imports a missing name at the top of the module would be refused as a collection failure. The new tests therefore reach the not-yet-built names through their module (`app.llm.build_messages`, `chat_module.MAX_TRADES_PER_REPLY`), so RED fails inside the test body.
- `uv sync` cannot open `~/.cache/uv` inside the sandbox. The venv was created once with `uv sync --frozen --offline` outside the sandbox. Nothing was downloaded and no dependency was added (`grep -c litellm backend/pyproject.toml` = 0).

## Threat Mitigations Verified

- T-03-08: caps before validation (15-trade and 12-change tests) and per-trade `TradeRequest` errors.
- T-03-09: 409 with exactly one executed trade, and the guard released after success and failure.
- T-03-10: 502, 503 and 504 leave chat, trades, positions, cash and the watchlist unchanged.
- T-03-12: during a slow call, SSE delivers 2 or more events and a manual trade returns 200.
- T-03-13: `prompt.py` and `chat.py` contain no log call. The startup log never shows the key (tested).
- T-03-14: a reset lands wholly before or wholly after a turn (deterministic tests for both orders, plus a race test).

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 03-09 can pass `build_messages(...)` output and `response_format()` straight to LiteLLM. It must map library errors to `LLMFailed` or `LLMTimeout` in the client. `ChatService` already lets them propagate and stores nothing.
- `test_any_other_value_leaves_chat_unavailable` assumes `OPENAI_API_KEY` is unset (the autouse fixture deletes it). Once 03-09 adds the real client, a key without `LLM_MOCK` gives the LiteLLM client, and these cases stay valid.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED

- All 7 created files exist on disk
- All 6 task commits are ancestors of HEAD
- Acceptance greps pass for all three tasks; `pytest -q tests` 453 passed; `ruff check` and `ruff format --check` clean; `grep -c litellm backend/pyproject.toml` = 0
