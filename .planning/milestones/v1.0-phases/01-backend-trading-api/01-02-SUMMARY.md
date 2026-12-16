---
phase: 01-backend-trading-api
plan: 02
subsystem: market-data
tags: [sse, fastapi, massive, httpx, logging, uv, pydantic, rich]

requires:
  - phase: market-data (pre-project, planning/MARKET_DATA_SUMMARY.md)
    provides: PriceCache (version + snapshot), price_events SSE generator, MassiveDataSource poller, market-demo
provides:
  - "current_event(cache): one serialized SSE event per cache version, shared by every stream (FIX-03)"
  - "_provider_error(response) and distinct 401 / 403-snapshot / 403-eod / 429 / transient Massive log messages (FIX-02)"
  - "Subprocess proof that every server module imports and app.main builds with rich blocked; market-demo exits with a `uv sync` hint (FIX-04)"
  - "Declared runtime floors fastapi>=0.168.1 and pydantic>=2.11, locked without moving any pin"
affects: [01-05 static frontend serving, app/api/schemas.py, phase 4 packaging]

actuals:
  tokens: 4665
  tasks: 3
  commits: 7
plan_head_before: 19833a4c9d661dcf8bf2e8c04be42e32c91f236c
plan_head_after: d989bcf46fb88dcbc68029b99ec56c33820e3a49

tech-stack:
  added: []
  patterns:
    - "Per-version memo in a module-level WeakKeyDictionary keyed by PriceCache (single event loop, no lock)"
    - "Version-first SSE loop: read cache.version (no copy), snapshot and serialize only on change"
    - "HTTP error logs carry the provider's body reason (error > message > status, 200 chars), never the key"
    - "Optional dev-only imports guarded with SystemExit carrying the install command"

key-files:
  created:
    - backend/tests/test_runtime_deps.py
  modified:
    - backend/app/market/stream.py
    - backend/tests/market/test_stream.py
    - backend/app/market/massive_source.py
    - backend/tests/market/test_massive.py
    - backend/app/market/demo.py
    - backend/pyproject.toml
    - backend/uv.lock

key-decisions:
  - "Kept uv.lock `revision = 5` after `uv lock` (local uv 0.12.15 rewrote it to 3); `uv lock --check` passes, so the diff is metadata-only"
  - "_delay_after_status parses the provider detail once up front for every status; 429 and transient branches are unchanged and ignore it"
  - "The rich-less demo test runs with check=False and asserts on stdout so RED fails on the planned assertion, not on CalledProcessError"

patterns-established:
  - "Serialize-once SSE: shared events come from current_event(cache), never from format_prices_event per client"
  - "Massive status classification: 401 = key, 403 = plan entitlement (mode-dependent), 429 = rate limit, other = transient"

requirements-completed: [FIX-02, FIX-03, FIX-04]

coverage:
  - id: D1
    description: "SSE serializes each cache version once, shared by every connected stream; none when no stream is connected"
    requirement: FIX-03
    verification:
      - kind: unit
        ref: "backend/tests/market/test_stream.py#test_many_streams_share_one_serialization_per_version"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_stream.py#test_current_event_reuses_the_string_until_the_cache_changes"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_stream.py#test_no_serialization_without_a_connected_stream"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_stream.py#test_current_event_for_an_empty_cache"
        status: pass
    human_judgment: false
  - id: D2
    description: "Massive 401 logs an auth ERROR naming MASSIVE_API_KEY with the provider reason; 403 snapshot/eod, 429 and transient each have distinct messages; key never logged"
    requirement: FIX-02
    verification:
      - kind: unit
        ref: "backend/tests/market/test_massive.py#test_401_logs_an_authentication_error_naming_the_key"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_massive.py#test_403_in_snapshot_mode_warns_about_snapshot_access"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_massive.py#test_403_in_eod_mode_logs_a_missing_end_of_day_entitlement"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_massive.py#test_429_logs_a_rate_limit_without_key_wording"
        status: pass
      - kind: unit
        ref: "backend/tests/market/test_massive.py#test_long_provider_error_is_truncated"
        status: pass
    human_judgment: false
  - id: D3
    description: "Server imports and builds with rich blocked; market-demo without rich exits with a `uv sync` message"
    requirement: FIX-04
    verification:
      - kind: integration
        ref: "backend/tests/test_runtime_deps.py#test_server_modules_import_without_rich"
        status: pass
      - kind: integration
        ref: "backend/tests/test_runtime_deps.py#test_demo_without_rich_explains_how_to_install"
        status: pass
    human_judgment: false
  - id: D4
    description: "pyproject declares fastapi>=0.168.1 and pydantic>=2.11; uv.lock records both while pinning fastapi 0.168.1 / pydantic 2.14.4"
    verification:
      - kind: other
        ref: "cd backend && uv lock --check (exit 0) + acceptance greps on uv.lock"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 02: Market-data fixes (FIX-02, FIX-03, FIX-04) Summary

**SSE events are serialized once per cache version through a WeakKeyDictionary memo, Massive HTTP errors are logged by cause with the provider's reason (401 names MASSIVE_API_KEY), and the server is proven to run without the dev-only `rich` package**

## Performance

- **Duration:** about 4 min (wall clock, measured)
- **Started:** 2026-12-15T15:22:39Z
- **Completed:** 2026-12-15T15:26:18Z
- **Tasks:** 3
- **Files modified:** 8 (1 created, 7 modified)

## Accomplishments

- `price_events` reads `cache.version` with no copy each poll, and on a change takes the event from `current_event(cache)`. Five streams over three updates now cost 4 serializations, down from 20. The wire format is unchanged, and so is every existing stream test.
- `_provider_error` takes the body's `error`, else `message`, else `status`, cut to 200 characters, and falls back to `"no detail"`. Each status gets its own log line: 401 gives an ERROR naming MASSIVE_API_KEY, 403 in snapshot mode a WARNING before switching to end-of-day, 403 in end-of-day mode an ERROR saying the plan lacks end-of-day data, 429 the rate-limit WARNING and any other status the transient WARNING. Backoff values are unchanged.
- `tests/test_runtime_deps.py` runs subprocesses with `sys.modules["rich"] = None`. It imports every `app.*` module except `app.market.demo` (`walk_packages` with a raising `onerror`) and builds `app.main.app`. `demo.py` now exits with ``run `uv sync` `` when `rich` is missing.
- `pyproject.toml` now declares `fastapi>=0.168.1` and `pydantic>=2.11`. In `uv.lock` only the finally-backend metadata changed, and the fastapi 0.168.1 and pydantic 2.14.4 pins did not move.

## Task Commits

1. **Task 1: SSE serialize-once per cache version (FIX-03)**: `3d1611c` (test, RED) → `699a249` (feat, GREEN)
2. **Task 2: Classify Massive errors (FIX-02)**: `65e34f1` (test, RED) → `3292bfd` (fix, GREEN)
3. **Task 3: Runtime-only server without rich + dependency floors (FIX-04)**: `479fdde` (test, RED) → `8fa38b3` (fix, GREEN) → `d989bcf` (chore, dependency floors)

## TDD Evidence (RED)

Each RED was captured as pytest JUnit XML and classified by `gsd-tools check tdd-red-evidence`. All three verdicts were `RED_EVIDENCE_OK` with reason `target_test_failed`.

- **Task 1:** target `tests.market.test_stream#test_many_streams_share_one_serialization_per_version`. It failed on `assert len(calls) <= 4` with 20 calls, one per client per version. Semantic assessment: the target ran and failed on the planned assertion. This was not a load or fixture fault.
- **Task 2:** target `tests.market.test_massive#test_401_logs_an_authentication_error_naming_the_key`. It failed because the old blended message `Massive rejected the request (HTTP 401): check MASSIVE_API_KEY and plan` does not contain the provider's `Unknown API Key`. Semantic assessment: the failure was on the planned assertion.
- **Task 3:** target `tests.test_runtime_deps#test_demo_without_rich_explains_how_to_install`. It failed on `'uv sync' in result.stdout` because the import raised a raw `ModuleNotFoundError`. Semantic assessment: the failure was on the planned assertion. The sibling server-import test passed in RED, as expected, since the server chain already avoided `rich`.

## Files Created/Modified

- `backend/app/market/stream.py`: `_events` memo (a WeakKeyDictionary), `current_event()` and the version-first `price_events` loop
- `backend/tests/market/test_stream.py`: 4 tests covering serialize-once, memo identity and reuse, the empty cache, and zero serializations with no stream
- `backend/app/market/massive_source.py`: `MAX_ERROR_DETAIL`, `_provider_error()`, and `_delay_after_status(response)` classifying by cause
- `backend/tests/market/test_massive.py`: caplog tests for 401 (JSON and non-JSON bodies), 403 snapshot and eod, 429, 503, truncation, and the field precedence of `_provider_error`
- `backend/app/market/demo.py`: `rich` imports guarded with a `SystemExit` that carries the `uv sync` hint
- `backend/tests/test_runtime_deps.py` (new): subprocess runtime-dependency tests
- `backend/pyproject.toml`: `fastapi>=0.168.1` and `pydantic>=2.11` floors
- `backend/uv.lock`: finally-backend `dependencies` and `requires-dist` metadata only

## Decisions Made

- After `uv lock`, the local uv 0.12.15 had rewritten the lockfile header from `revision = 5` to `revision = 3`. I put back `revision = 5` so the diff contains only metadata. `uv lock --check` still exits 0.
- The detail is parsed once at the top of `_delay_after_status`, as the plan specified (`derive status and detail`). The 429 and transient branches are word-for-word unchanged.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Kept the uv.lock revision header unchanged**
- **Found during:** Task 3 (dependency floors)
- **Issue:** `uv lock` with the older local uv (0.12.15) downgraded `revision = 5` to `revision = 3`. That change is outside the "metadata only" intent of Task 3 and would also conflict with lockfiles from the other worktrees.
- **Fix:** I restored `revision = 5` by hand. `uv lock --check` exits 0.
- **Files modified:** backend/uv.lock
- **Verification:** `uv lock --check` exits 0. Only the finally-backend `dependencies` and `requires-dist` lines differ from base.
- **Committed in:** d989bcf

**2. [Rule 1 - Test correctness] The rich-less demo test asserts on stdout, not on a CalledProcessError**
- **Found during:** Task 3 (RED)
- **Issue:** With `check=True`, the RED failure was a `CalledProcessError` instead of the planned "uv sync" assertion.
- **Fix:** `_run(..., check=False)` now asserts `"uv sync" in result.stdout` (with stderr as the failure message) and also asserts a zero exit.
- **Files modified:** backend/tests/test_runtime_deps.py
- **Committed in:** 479fdde

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 test correctness)
**Impact on plan:** Neither fix adds scope. Both keep the lockfile diff minimal and make the RED evidence point at the planned assertion.

## Issues Encountered

None.

## Verification

- `cd backend && .venv/bin/python -m pytest -q tests`: 120 passed (baseline 102)
- `ruff check app tests` and `ruff format --check app tests`: clean
- `UV_CACHE_DIR="$TMPDIR/uv-cache" uv lock --check`: exit 0
- Acceptance greps: all pass. `def current_event`, `WeakKeyDictionary` (2), `HTTP 401`, `does not include end-of-day data`, `def _provider_error`, `"pydantic>=2.11"`, `"fastapi>=0.168.1"`, `specifier = ">=0.168.1"`, `{ name = "pydantic", specifier = ">=2.11" }`, fastapi `version = "0.168.1"` (==1) and `SystemExit` in demo.py.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plan 01-05 can rely on `fastapi>=0.168.1` for `app.frontend()`, and `app/api/schemas.py` can import pydantic directly.
- The `FINALLY_DB_PATH` env var set in the runtime-deps subprocess has no effect until plan 01-01 adds it. The test passes either way, because nothing touches the database at import.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*

## Self-Check: PASSED
