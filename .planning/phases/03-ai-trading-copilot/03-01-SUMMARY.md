---
phase: 03-ai-trading-copilot
plan: 01
subsystem: api
tags: [fastapi, pydantic, chat, llm-mock, sqlite, asyncio]

requires:
  - phase: 01-api-foundation
    provides: Portfolio service (single lock, to_thread units), TradeRequest, require_same_origin, {"detail": str} error handlers
provides:
  - app/llm seam (LLMClient Protocol, LLMReply/LLMTrade/LLMWatchlistChange, MockLLMClient, UnavailableLLMClient, create_llm_client)
  - ChatService (single-flight guard, LLM call outside the lock) and plan_actions (D-3 validation)
  - Portfolio.apply_chat_turn / recent_chat / chat_history, _trade_locked / _add_watch_locked / _remove_watch_locked, TradeCommand / WatchCommand
  - GET /api/chat and POST /api/chat (same-origin guarded), app.state.chat_service
  - LLMUnavailable (503), LLMFailed (502), LLMTimeout (504), ChatBusy (409) with fixed detail constants
  - ChatRequest (1..2000 chars after strip), flatten_validation_errors
affects: [03-04 prompt and mock unit tests, 03-05+ chat caps/concurrency, 03-09 LiteLLM client, 04 Playwright chat E2E]

actuals:
  tokens: 10150
  tasks: 2
  commits: 2

plan_head_before: 04c642b01145dc8f456bc49c2f5d6fc4bd8d7eb6
plan_head_after: b9b44c8d448af446feadace369131b187f98d796

tech-stack:
  added: []
  patterns:
    - "Locked-body split: public Portfolio methods are `async with self._lock` plus a `_..._locked` call, so a multi-action unit can hold the non-reentrant lock once"
    - "LLM seam chosen once at startup by create_llm_client(); the mock returns the same LLMReply type and shares the plan/execute/store path"
    - "LLM schema strict on shape, loose on values; values validated per action so one bad value fails one action"
    - "Chat router included directly by app.main, never by app/api/__init__.py (import-cycle rule, guarded by a subprocess test)"

key-files:
  created:
    - backend/app/llm/__init__.py
    - backend/app/llm/schema.py
    - backend/app/llm/mock.py
    - backend/app/llm/client.py
    - backend/app/services/chat.py
    - backend/app/api/chat.py
    - backend/tests/api/test_chat.py
    - backend/tests/test_import_cycles.py
  modified:
    - backend/app/errors.py
    - backend/app/api/errors.py
    - backend/app/api/schemas.py
    - backend/app/services/portfolio.py
    - backend/app/main.py
    - backend/tests/conftest.py

key-decisions:
  - "CHAT-09: a concurrent POST /api/chat is rejected with 409 ChatBusy (boolean check-and-set in ChatService.send, no await between), never queued"
  - "Chat message cap is 2000 characters after strip (ChatRequest), 422 above it"
  - "Chat persistence lives in Portfolio.apply_chat_turn, which holds the portfolio lock for the whole turn, so reset and manual trades land wholly before or after an AI turn"
  - "History is always ORDER BY id; both rows of a turn share one created_at and are inserted user-first in one transaction"
  - "An invalid LLM ticker is echoed stripped, uppercased and cut to 12 characters; a non-finite quantity echo is stored as null (json.dumps allow_nan=False)"

patterns-established:
  - "apply_chat_turn accepts commands or pre-failed result dicts, appending the dicts verbatim"
  - "Autouse test fixture sets LLM_MOCK=true and deletes OPENAI_API_KEY for every backend test"

requirements-completed: [CHAT-01, CHAT-04, CHAT-05, CHAT-07]

coverage:
  - id: D1
    description: "Mock-mode POST /api/chat 'buy 1 AAPL' executes through ChatService, plan_actions and Portfolio.apply_chat_turn, is stored as two rows and is returned by GET /api/chat; GET /api/portfolio shows the position"
    requirement: CHAT-01
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_mock_buy_executes_stores_and_restores"
        status: pass
    human_judgment: false
  - id: D2
    description: "Every LLM trade is validated with TradeRequest and every watchlist ticker with normalize_ticker; bad values become failed results while the other actions run (D-3)"
    requirement: CHAT-04
    verification:
      - kind: unit
        ref: "backend/tests/api/test_chat.py#test_plan_actions_fails_bad_values_with_readable_errors"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_bad_actions_fail_alone_and_store_as_valid_json"
        status: pass
    human_judgment: false
  - id: D3
    description: "GET /api/chat returns the conversation oldest first by id, adjacent rows share created_at, fresh and post-reset databases return no messages, text round-trips verbatim"
    requirement: CHAT-05
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_history_is_ordered_by_id_within_one_second"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_turn_rows_are_adjacent_and_share_created_at"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_reset_clears_the_conversation"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_unicode_newlines_and_markup_round_trip_verbatim"
        status: pass
    human_judgment: false
  - id: D4
    description: "All five PLAN.md §9 mock rows over HTTP, idempotent re-sends, and the 503 path when no client is available"
    requirement: CHAT-07
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_sell_without_shares_is_a_failed_trade"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_add_then_remove_pypl"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_other_message_gets_default_reply_with_empty_actions"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_buy_twice_executes_twice"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_unavailable_returns_503_and_stores_nothing"
        status: pass
    human_judgment: false
  - id: D5
    description: "Request validation (422 empty/whitespace/2001 chars/extra field/missing body), 403 cross-origin, and the import-cycle guard"
    verification:
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_bad_message_is_422_and_stores_nothing"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_chat.py#test_cross_origin_post_is_403"
        status: pass
      - kind: unit
        ref: "backend/tests/test_import_cycles.py#test_chat_modules_import_first_without_a_cycle"
        status: pass
    human_judgment: false

duration: 5min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 01: Backend Chat Seam (Mock Tracer) Summary

**A mock-mode `POST /api/chat` now runs end to end: ChatService gets the reply from MockLLMClient, plan_actions validates it with TradeRequest (D-3), and Portfolio.apply_chat_turn executes it under one lock and stores both chat rows. `GET /api/chat` returns the conversation, and the 503/422/403 paths store nothing.**

## Performance

- **Duration:** about 5 min of execution (after reading the context)
- **Started:** 2026-12-16T00:58:40Z
- **Completed:** 2026-12-16T01:03:12Z
- **Tasks:** 2
- **Files modified:** 14 (8 created, 6 modified)

## Accomplishments

- Built the `app/llm` seam. The `LLMReply` schema is strict on shape and loose on values. `MockLLMClient` implements PLAN.md §9's five-row table, `UnavailableLLMClient` raises 503, and `create_llm_client()` picks between them from `LLM_MOCK`. No LLM library is imported anywhere.
- Split `Portfolio` into public locked wrappers and `_..._locked` bodies. Added `apply_chat_turn`, which runs watchlist changes before trades, each independently, then stores the user and assistant rows in one transaction with `allow_nan=False`. Also added `recent_chat` and `chat_history`, both ordered by id.
- Added `ChatService` with the single-flight 409 guard. The LLM call happens before the lock is taken. `plan_actions` turns each value that fails `TradeRequest` or `normalize_ticker` into a failed result with a readable error.
- Added `GET /api/chat` and `POST /api/chat`, the second behind the same-origin guard, plus 503/502/504/409 handlers with fixed detail strings. `ChatRequest` caps messages at 2000 characters after strip, and `flatten_validation_errors` is shared with the 422 handler.
- Added 31 new tests (27 HTTP/unit in `test_chat.py`, 4 subprocess import-order tests). The full backend suite is 352 passed, and ruff check and format are clean.

## Task Commits

1. **Task 1: Backend tracer, mock "buy 1 AAPL" through every layer** - `d5834a7` (feat)
2. **Task 2: Harden the chat seam over HTTP; import-cycle guard** - `b9b44c8` (test)

**Plan metadata:** committed with this SUMMARY (docs)

## TDD Gate Compliance (Task 2)

- **RED:** not achieved. Task 2's tests were written against a codebase where the Task 1 tracer had already built the behaviors they describe. All 31 passed on their first run, so there is no RED evidence record, and none was fabricated.
- **Investigation (tdd.md "If test passes: feature exists or test is wrong"):** to show the tests are not vacuous, four mutations were applied to the committed code and each one was caught:
  - M1: dropping the finite check on the quantity echo failed 2 tests.
  - M2: ordering history by `created_at` instead of id failed 6.
  - M3: adding the chat router to `app/api/__init__.py` failed 2 import-cycle tests.
  - M4: removing `strip_whitespace` from `ChatRequest` failed 2.
  Each mutation was reverted with a per-file `git checkout --`.
- **GREEN:** no production change was needed. The commit is `test(03-01)` only.
- **REFACTOR:** none.

## Files Created/Modified

- `backend/app/errors.py` - four detail constants plus `LLMUnavailable`, `LLMFailed`, `LLMTimeout`, `ChatBusy`
- `backend/app/api/errors.py` - 503/502/504/409 handlers, placed before the catch-all; `_flatten` now delegates to the shared helper
- `backend/app/api/schemas.py` - `flatten_validation_errors`, `ChatRequest`, `MAX_CHAT_MESSAGE_LENGTH`
- `backend/app/api/chat.py` - chat router and `get_chat_service`
- `backend/app/llm/{__init__,schema,mock,client}.py` - the LLM seam
- `backend/app/services/portfolio.py` - locked-body split, chat commands, `apply_chat_turn`, chat read units
- `backend/app/services/chat.py` - `ChatService`, `plan_actions`
- `backend/app/main.py` - `app.state.chat_service` in the lifespan; chat router included after `api_router` and before `api_not_found`
- `backend/tests/conftest.py` - autouse `LLM_MOCK=true` fixture that also deletes `OPENAI_API_KEY`
- `backend/tests/api/test_chat.py`, `backend/tests/test_import_cycles.py` - new tests

## Decisions Made

All five discretion items resolved in the plan were applied as written: 409 for busy, the 2000-character cap, persistence inside `Portfolio` under one lock, the import-cycle rule, and the `create_llm_client` order. One detail the plan left open: an invalid watchlist ticker's error is `str(InvalidTickerError)` (for example `Invalid ticker: 'not a ticker!!'`), and an invalid trade's error is the flattened Pydantic message (for example `quantity: Quantity can have at most 4 decimal places`).

## Deviations from Plan

**1. [Rule 3 - Blocking] Backend venv sync needed the sandbox lifted**
- **Found during:** setup, before Task 1
- **Issue:** `uv sync --frozen` with `UV_CACHE_DIR="$TMPDIR/uv-cache"` tried to reach PyPI because that cache was empty. The default cache `~/.cache/uv` is not writable inside the sandbox.
- **Fix:** ran `uv sync --frozen --offline` outside the sandbox against the existing uv cache. Nothing was downloaded and no dependency was added.
- **Files modified:** none (only `backend/.venv`, which is gitignored)

**2. [TDD process] Task 2 had no RED phase**
- See TDD Gate Compliance above. Task 1 (the tracer) already implemented the behaviors, so the hardening tests passed immediately. Mutation testing stood in for RED evidence. The plan structure (tracer before the tdd task) makes this expected.

Two extra assertions go slightly beyond the plan's behavior bullets: messages are stripped before storage, and removing an unwatched ticker gives a failed `PYPL is not on the watchlist` result. Neither changes behavior.

**Total deviations:** 1 auto-fixed (Rule 3, environment only), plus 1 TDD process note. **Impact:** none on the code or the wire contract.

## Issues Encountered

None beyond the sandbox cache issue above.

## User Setup Required

None. No external service configuration is required; mock mode needs no key.

## Next Phase Readiness

- Plan 03-02 (frontend chat) can rely on the wire contract in the interfaces block exactly as built.
- Plan 03-04 replaces the one-message list in `ChatService.send` with the full prompt, using `recent_chat`. Plan 03-09 inserts the LiteLLM branch into `create_llm_client` between mock and unavailable.
- REQUIREMENTS.md was not edited. CHAT-01/04/05/07 may be shared with sibling plans, so the orchestrator's post-wave requirements pass settles them.

## Self-Check: PASSED

- All 8 created files exist on disk.
- Commits `d5834a7` and `b9b44c8` are ancestors of HEAD.
- Acceptance greps: ChatBusy=1, apply_chat_turn=1, TradeRequest.model_validate=2, require_same_origin=2, `from app.api.chat import`=1, UNAVAILABLE_DETAIL in client.py=4, `import app.services.chat`=2, allow_nan=False=1, litellm in pyproject=0.
- `pytest -q tests`: 352 passed. `ruff check` and `ruff format --check` are clean.
