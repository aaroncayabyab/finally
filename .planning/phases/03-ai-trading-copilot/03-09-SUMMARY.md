---
phase: 03-ai-trading-copilot
plan: 09
subsystem: api
tags: [litellm, openai, gpt-6-luna, structured-outputs, supply-chain, uv]

requires:
  - phase: 03-ai-trading-copilot (03-01)
    provides: "app/errors.py LLMFailed/LLMTimeout/LLMUnavailable with fixed details; app.llm package"
  - phase: 03-ai-trading-copilot (03-04)
    provides: "LLMClient protocol, MockLLMClient, UnavailableLLMClient, create_llm_client, LLMReply, response_format() 'finally_reply', build_messages, ChatService"
provides:
  - "litellm==1.113.4 exact pin, hash-locked in backend/uv.lock (37 -> 83 packages), human-reviewed before install"
  - "LiteLLMClient: openai/gpt-6-luna, strict response_format, reasoning_effort low, timeout 30, num_retries 0, outer 35 s ceiling, failure mapping to 502/504, parse_reply"
  - "create_llm_client key branch: LLM_MOCK first, then a non-blank OPENAI_API_KEY, else unavailable"
  - "app.llm.smoke: opt-in real-model smoke run (FINALLY_LIVE_LLM=1)"
affects: [04-packaging, docker, e2e]

plan_head_before: 50207ebbd66bdd9548a8923a218b5aba2f8a6c5c
plan_head_after: 51a0a297ea611429c0c87e2c469bf70d16d83743

actuals:
  tokens: 113783   # chars/4 over the realized diff (455,138 chars); uv.lock alone is 425,593 chars, code and tests 29,545 (~7,400 tokens)
  tasks: 4
  commits: 4

tech-stack:
  added: ["litellm 1.113.4", "openai 3.69.1 (transitive)", "45 further transitive packages (see Task 1 record)"]
  patterns:
    - "Lazy third-party import in a constructor run at startup, with safe env defaults set first"
    - "Injected completion callable so no test can reach the network"
    - "Lock with uv add --no-sync, human review, then uv sync --frozen"

key-files:
  created:
    - backend/app/llm/litellm_client.py
    - backend/app/llm/smoke.py
    - backend/tests/llm/test_litellm_client.py
    - backend/tests/llm/test_smoke.py
  modified:
    - backend/pyproject.toml
    - backend/uv.lock
    - backend/app/llm/client.py
    - backend/app/llm/__init__.py
    - backend/tests/conftest.py

key-decisions:
  - "litellm pinned exactly at 1.113.4 (not 1.113.5, hours old at research time); the human approved the lock before anything was installed"
  - "litellm.Timeout and TimeoutError are caught before the catch-all; every other exception is LLMFailed and logs the class name only"
  - "LITELLM_MODE=PRODUCTION and LITELLM_LOCAL_MODEL_COST_MAP=True are set with setdefault before the lazy import (client and tests/conftest.py); Phase 4 must set both as Docker ENV"
  - "LiteLLMClient is imported at module top in client.py: the module never imports litellm, only construction does, so mock and no-key startups still never load it"

patterns-established:
  - "Real-model checks live in an opt-in module (FINALLY_LIVE_LLM=1) run by a human, never in pytest"

requirements-completed: [CHAT-01, CHAT-02, CHAT-06]

coverage:
  - id: D1
    description: "litellm==1.113.4 exact pin, hash-locked resolution, human supply-chain review before install, post-install .pth/sitecustomize scan clean"
    requirement: CHAT-02
    verification:
      - kind: other
        ref: "grep -c '\"litellm==1.113.4\"' backend/pyproject.toml; grep -c '^name = \"litellm\"' backend/uv.lock; lock entry count 83"
        status: pass
    human_judgment: true
    rationale: "Package legitimacy is a human judgment; the human approved the Task 2 review (relayed by the orchestrator)."
  - id: D2
    description: "LiteLLMClient call shape (model, strict response_format, reasoning_effort low, timeout 30, num_retries 0, api_key; no temperature/drop_params/stream/max_tokens)"
    requirement: CHAT-02
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_the_call_carries_exactly_the_verified_kwargs"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_the_call_never_carries_params_that_break_or_bloat_it"
        status: pass
    human_judgment: false
  - id: D3
    description: "Failure mapping: timeouts (litellm.Timeout, TimeoutError, outer ceiling) to 504; every other error and malformed output to 502; nothing stored; logs carry the class name only"
    requirement: CHAT-06
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_a_timeout_raises_llm_timeout"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_the_outer_ceiling_stops_a_call_that_never_returns"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_any_other_error_raises_llm_failed_and_logs_only_its_class"
        status: pass
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_a_malformed_reply_raises_llm_failed"
        status: pass
      - kind: integration
        ref: "backend/tests/llm/test_litellm_client.py#test_a_real_timeout_is_a_504_and_stores_nothing"
        status: pass
    human_judgment: false
  - id: D4
    description: "Key branch in create_llm_client and lazy loading: mock wins over a key, a key gives LiteLLMClient, a blank key gives unavailable, mock and no-key startups never import litellm"
    requirement: CHAT-02
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_litellm_client.py#test_a_key_without_mock_gives_the_litellm_client"
        status: pass
      - kind: integration
        ref: "backend/tests/llm/test_litellm_client.py#test_mock_and_no_key_startups_never_load_litellm"
        status: pass
      - kind: integration
        ref: "backend/tests/llm/test_litellm_client.py#test_a_valid_real_reply_executes_its_trade"
        status: pass
    human_judgment: false
  - id: D5
    description: "Real gpt-6-luna turn (smoke run) and the browser walkthrough with a real key, mock mode and no key"
    requirement: CHAT-01
    verification:
      - kind: unit
        ref: "backend/tests/llm/test_smoke.py (fake acompletion only)"
        status: pass
    human_judgment: true
    rationale: "Only a human with the key can run the live call. The human approved Task 4 but did not provide the smoke output or per-step results, so the verbatim live evidence is missing (see Follow-ups)."

duration: 22min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 9: Real Model via LiteLLM Summary

**The chat now reaches gpt-6-luna through a human-approved, hash-locked `litellm==1.113.4`. `LiteLLMClient` makes one call per message with no retries, a 30 s timeout and an outer 35 s ceiling. Any timeout maps to 504 and any other failure to 502; the server logs only the exception's class name. There is also an opt-in smoke module (`FINALLY_LIVE_LLM=1`) for a run with the real key.**

## Performance

- **Duration:** about 22 min of execution, spread across two human checkpoints
- **Started:** 2026-12-16T01:46:40Z
- **Completed:** 2026-12-16T02:09Z
- **Tasks:** 4 (2 automated, 2 human checkpoints)
- **Files changed:** 9

## Accomplishments

- `litellm==1.113.4` is pinned and its resolution is in the lock. Nothing was installed until a human approved the lock.
- `LiteLLMClient` uses the call shape checked against the 1.113.4 source, maps every failure to 502 or 504, and parses replies with `parse_reply`.
- `create_llm_client` checks `LLM_MOCK` first, then a non-blank `OPENAI_API_KEY`, and otherwise reports chat as unavailable.
- Mock-mode and no-key startups never import litellm. With a key, litellm loads once at startup, which takes about 1.5 s.
- `app.llm.smoke` is ready for a manual run with the real model.
- Backend: 495 tests pass (42 new). Frontend gate is green.

## Task Commits

1. **Task 1: Lock litellm==1.113.4 without installing it.** `da068cc` (chore)
2. **Task 2: Human supply-chain review.** Approved by the human; the orchestrator relayed the approval. No commit.
3. **Task 3: Install, LiteLLMClient, key branch, smoke module, phase gate (TDD).**
   - RED: `efd84d3` (test)
   - GREEN: `3655915` (feat)
   - REFACTOR: `51a0a29` (refactor)
4. **Task 4: Real-model smoke run and browser walkthrough.** Approved by the human; the orchestrator relayed the approval. No commit. See the Task 4 record below.

**Plan metadata:** recorded in the docs commit that adds this SUMMARY.

## Files Created/Modified

- `backend/pyproject.toml`: one added line, `"litellm==1.113.4"`, with a comment citing PLAN.md §9 and this plan.
- `backend/uv.lock`: 46 added packages with sha256 hashes; no existing pin changed.
- `backend/app/llm/litellm_client.py`: `MODEL`, `TIMEOUT_SECONDS`, `CEILING_MARGIN_SECONDS`, `LiteLLMClient` and `parse_reply`.
- `backend/app/llm/client.py`: the key branch in `create_llm_client`. It logs `Chat LLM: openai/gpt-6-luna via LiteLLM` and never logs the key.
- `backend/app/llm/__init__.py`: exports `LiteLLMClient`.
- `backend/app/llm/smoke.py`: the opt-in smoke run. Its `main()` returns 0 (ok), 1 (failed) or 2 (not enabled).
- `backend/tests/conftest.py`: sets `LITELLM_MODE=PRODUCTION` and `LITELLM_LOCAL_MODEL_COST_MAP=True` at import, before anything can import litellm.
- `backend/tests/llm/test_litellm_client.py`: fake-completion tests of the call shape, error mapping, parsing, logging, environment defaults, the factory, lazy loading, and the HTTP 504 and executed-trade paths.
- `backend/tests/llm/test_smoke.py`: tests that the smoke module refuses to run unless enabled, plus a full run against a fake `litellm.acompletion`.

## Task 1 Record: Lock Resolution

- **Command:** `uv add --no-sync "litellm==1.113.4"`. It resolved 83 packages and installed nothing; `uv lock --check` passes.
- **Lock size:** 37 package entries before, 83 after (46 added). Nothing was removed and no existing version changed.
- **Existing pins:** these are unchanged: fastapi 0.168.1, starlette 1.10.0, uvicorn 0.57.0, httpx 0.29.0, pydantic 2.14.4, pydantic-core 2.50.5, anyio 4.16.0.
- **Packages added:** aiohappyeyeballs 2.7.1, aiohttp 3.14.5, aiosignal 1.4.0, attrs 26.1.0, boto3 1.45.1, botocore 1.45.1, charset-normalizer 3.5.3, fastuuid 0.14.0, filelock 4.6.1, frozenlist 1.8.0, fsspec 2026.9.0, h2 4.4.1, hf-xet 1.8.2, hpack 4.2.0, httpcore2 2.18.1, httpx2 2.18.1, httpx2-jsfetch 1.0, huggingface-hub 2.7.0, hyperframe 6.1.0, importlib-metadata 8.9.0, jinja2 3.1.6, jiter 0.19.0, jmespath 1.1.0, jsonschema 4.26.0, jsonschema-specifications 2025.9.1, litellm 1.113.4, markupsafe 3.0.4, multidict 7.3.0, openai 3.69.1, propcache 0.5.4, pydantic-settings 2.16.4, python-dateutil 4.0.0, referencing 0.37.0, regex 2026.12.10, requests 2.34.2, rpds-py 2026.9.1, s3transfer 0.19.4, sniffio 1.3.1, tiktoken 0.14.0, tokenizers 0.23.3, tqdm 4.70.2, truststore 0.10.5, tzdata 2026.6, urllib3 2.8.1, yarl 1.25.1, zipp 4.1.2.
- **Names flagged for the human review:**
  - `httpx2` and `httpcore2` 2.18.1 resemble httpx and httpcore. Both point to github.com/pydantic/httpx2, and httpx2's author is Tom Christie. openai 3.69.1 and huggingface-hub depend on httpx2.
  - `httpx2-jsfetch` 1.0 has weak provenance: 2 releases and no project URLs. It is required only when `sys_platform == 'emscripten'`, so it is never installed here.
- **litellm 1.113.4 sha256 hashes:**
  - sdist: `b42a36b29200038b14c187f56e82dbeb0e1af6ea7a2b6affcf37d0aee7467ec8`
  - macOS x86_64: `4f125cd0…598e`
  - macOS arm64: `63c7e66df18f1d75683d644d0845dd747608a464cdf11f994c4a90b69cdcff40`
  - manylinux aarch64: `891b5582…3def`
  - manylinux x86_64: `7f4d0044cbf6ac65332d3dc6f68a6dfc9d04b3c7b03903b9e825e75be77ffe59` (matches the RESEARCH scan)
  - musllinux aarch64: `d72db7be…c0eb`
  - musllinux x86_64: `2c4c76e9…fea3`
  - win_amd64: `8689c9fa…f180`
- **Compromised releases:** 1.82.7, 1.82.8 and 1.107.0 appear nowhere in the lock, and none of them is in PyPI's current litellm release index.

## Task 3 Record: Install, Tests, Implementation and Gates

### Install and post-install scan

- `uv sync --frozen` installed from the approved lock into `backend/.venv`.
- **The worktree venv runs CPython 3.14.2.** uv chose the host interpreter. The project floor (`requires-python >= 3.12`) and the Docker target (Python 3.12 slim) are both 3.12, so these results were not produced on 3.12. The lock is the same either way. The one marker that depends on the Python version is `fastuuid` (`python_full_version < '3.15'`), and it applies on both.
- Site-packages contains three `.pth` files. None comes from the newly added packages:
  - `_editable_impl_finally_backend.pth`: the project's own editable install
  - `_virtualenv.pth`: written by uv when it creates the venv
  - `a1_coverage.pth`: from coverage 7.18.0, which was already locked
- No `sitecustomize`, `usercustomize`, `cook.py` or `litellm_init*` exists anywhere in `.venv`. litellm's RECORD (4,669 entries) lists no `.pth` file.
- The installed wheel is `cp310-abi3-macosx_11_0_arm64`, whose hash is in the reviewed lock.

### RED (`efd84d3`)

- **Run:** pytest with `--junitxml` over the two new test files: 42 tests, 38 failed, 4 passed, exit 1.
- **Classifier:** `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`).
- **Target test:** `tests.llm.test_litellm_client#test_litellm_client_is_exported_from_app_llm`.
- **Semantic assessment:**
  - The target ran and failed on its single planned assertion: `'LiteLLMClient' in app.llm.__all__` was false.
  - The other failures are a `ModuleNotFoundError` raised inside each test body, because `app.llm.litellm_client` and `app.llm.smoke` did not exist yet. That is the expected reason, and none of them is a collection or fixture failure.
  - The 4 tests that already passed are guards for behavior that was already correct: mock wins over a key, a blank key gives unavailable, and mock or no-key startups never load litellm in a fresh interpreter.

### GREEN (`3655915`)

- Added `litellm_client.py`, the key branch, the export and `smoke.py`.
- The backend suite went from 453 to 495 tests, all passing.

### REFACTOR (`51a0a29`)

- In the two test files, I replaced the RED-phase import-on-use helpers with ordinary top-level imports. Nothing in `app/` changed, and the tests still pass.

### Gates

All of these exit 0:

| Check | Result |
|---|---|
| `pytest tests` (backend) | 495 passed |
| `ruff check app tests` | clean |
| `ruff format --check app tests` | clean |
| `npm --prefix frontend test` | 567 passed, 1 skipped, 37 of 38 files; the frontend was not touched by this plan |
| `npm --prefix frontend run lint` | clean |
| `npm --prefix frontend run typecheck` | clean |
| `NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build` | produced `frontend/out/index.html` |
| Served-export check: `create_app(static_dir=../frontend/out)` | returns 200 for `/` with `<title>FinAlly</title>` |

The build had to run outside the sandbox, because Turbopack binds a local port.

**Acceptance criteria:**
- `num_retries=0`, `reasoning_effort="low"` and `"openai/gpt-6-luna"` each appear once in `litellm_client.py`.
- `FINALLY_LIVE_LLM` appears in `smoke.py` (4 occurrences).
- `setdefault("LITELLM_MODE", "PRODUCTION")` appears once in `tests/conftest.py`.
- `drop_params` appears only in a comment that says never to set it; `set_verbose` and callbacks appear nowhere in `app/`.

### Other findings

- Constructing `LiteLLMClient`, which imports litellm, takes about 1.5 s. It happens once in the lifespan, never per request.
- I probed litellm directly with a fake key against `127.0.0.1:9` (connection refused, so no OpenAI traffic):
  - The prompt and a masked `Authorization` header appear only in LiteLLM's DEBUG lines. Nothing was logged at WARNING or above.
  - LiteLLM's logger is left at NOTSET, so it inherits the root WARNING level. Under uvicorn those DEBUG lines are therefore not shown.
  - The refused connection surfaced as `litellm.InternalServerError`, which maps to 502.

## Task 4 Record: Real-Model Smoke Run and Browser Walkthrough

- **Status:** approved by the human (relayed by the orchestrator). The reply was the single word "approved".
- **The smoke-run output was not provided, and neither were the per-step results for steps 2 to 4.** The verbatim live evidence for CHAT-01 and CHAT-02 is therefore missing from this SUMMARY. None of it has been invented or paraphrased.
- Nothing in this record confirms any of the following, because nobody reported them:
  - that gpt-6-luna accepts the strict `json_schema` together with `reasoning_effort="low"`
  - the real latency
  - the `finish_reason` on a normal turn
  - which exception class a real timeout raises
  - the browser behavior with a real key, in mock mode and with no key

## Follow-ups / Human Verification

1. **CHAT-01 / CHAT-02 live evidence (open).**
   - Re-run the smoke check and paste its full output into this SUMMARY. From the backend directory of a checkout that has run `uv sync --frozen`:
     ```
     set -a && . <repo>/.env && set +a && FINALLY_LIVE_LLM=1 .venv/bin/python -m app.llm.smoke; echo "exit=$?"
     ```
   - Expect `exit=0`, `finish_reason: stop`, and `raised: LLMTimeout (cause: Timeout)`.
   - Also record one line each for steps 2 to 4 of the Task 4 walkthrough.
2. **Phase 4 (Docker):**
   - Set `ENV LITELLM_MODE=PRODUCTION` and `ENV LITELLM_LOCAL_MODEL_COST_MAP=True`.
   - Install with `uv sync --frozen`.
   - Run the backend suite on Python 3.12. This plan's results come from a 3.14.2 venv.
3. **Broken-windows ledger:** `.planning/WINDOWS.md` does not exist in this tree, and shared planning artifacts are owned by the orchestrator. So the missing-evidence item was not appended there. The orchestrator may want to log it as `unrun-verify` for phase 03.

## Decisions Made

- The client mirrors RESEARCH Pattern 2 exactly. The parameter is called `ceiling_margin`, as in the plan's interface block.
- The smoke context is $10,000 cash, no positions, and AAPL and NVDA on the watchlist with sample prices. That is enough for the model to describe a fresh account.
- No LiteLLM logger levels are configured. Changing them would mean touching third-party logging, which the plan forbids, and the default root level already hides LiteLLM's DEBUG prompt lines.

## Deviations from Plan

Two minor ones, neither changing behavior:

1. **[Rule 3, structure] Where `LiteLLMClient` is imported.** The plan asked for an import inside `create_llm_client`. It is imported at the top of `client.py` instead. That module never imports litellm; only constructing the client does. The fresh-interpreter tests prove that mock and no-key startups never load litellm.
2. **[Rule 2, correctness] `parse_reply` covers more broken responses.** It also turns `choices=None` and a choice with no `message` into `LLMFailed`. Both cases are tested.

There are no other deviations.

## Issues Encountered

- `next build` failed inside the sandbox with "binding to a port: Operation not permitted". Turbopack needs a local port, so I re-ran it outside the sandbox and it passed.

## User Setup Required

None beyond the existing `OPENAI_API_KEY` in `.env`.

## Next Phase Readiness

- Phase 3's chat backend is complete for mock and real modes. The live-model evidence is the open follow-up above.
- Phase 4 notes are listed under Follow-ups.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED

- All six key files exist on disk.
- Commits da068cc, efd84d3, 3655915 and 51a0a29 are ancestors of HEAD.
- The RED commit (efd84d3) precedes the GREEN commit (3655915).
- The acceptance greps and the plan-level verification commands pass (see Gates).
- The Task 4 live evidence is missing. This is recorded as an open follow-up, not as a failed check.
