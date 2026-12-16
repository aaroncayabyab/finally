---
phase: 01-backend-trading-api
plan: 05
subsystem: api
tags: [fastapi, error-handlers, csrf, origin-check, static-files, logging]

requires:
  - phase: 01-backend-trading-api
    provides: "01-01: POST /api/portfolio/trade, Portfolio service, TradeRejected/NotOnWatchlist, TradeRequest schema, api_router"
provides:
  - "install_error_handlers: every error is JSON {\"detail\": str}; 422s flattened, TradeRejected 400, NotOnWatchlist 404, generic 500"
  - "app/api/system.py: GET /api/health and the /api/{path:path} JSON 404 catch-all (api_not_found)"
  - "app/api/deps.py: get_portfolio, get_price_cache, get_market_source, require_same_origin (D-01, 403)"
  - "create_app(static_dir) factory with registration order: handlers, stream, api_router, api_not_found, frontend"
  - "resolve_static_dir (FINALLY_STATIC_DIR, backend/static, frontend/out) and guarded app.frontend('/')"
  - "configure_logging: one idempotent INFO StreamHandler on the app logger"
  - "tests/api fixtures: running_app, client (raise_app_exceptions=False), frozen_cache"
affects: [01-02, 01-03, 01-06, 01-07, phase-2-frontend, phase-3-chat, phase-4-e2e]

actuals:
  tokens: 6830
  tasks: 3
  commits: 6
plan_head_before: ab026ea548ecb4754a125085363ec48a2513f323
plan_head_after: 7cd5b56c2ad65b94b7b3f056107abf44641d322c

tech-stack:
  added: []
  patterns:
    - "Every mutating route declares dependencies=[Depends(require_same_origin)]"
    - "Route dependencies use Annotated[T, Depends(fn)] (ruff B008 rejects Depends() defaults)"
    - "API routers are included before api_not_found; app.frontend is mounted last and only when index.html exists"
    - "API tests use tests/api fixtures: client over ASGITransport with raise_app_exceptions=False, frozen_cache for exact prices"

key-files:
  created:
    - backend/app/api/errors.py
    - backend/app/api/system.py
    - backend/app/api/deps.py
    - backend/tests/api/__init__.py
    - backend/tests/api/conftest.py
    - backend/tests/api/test_http_contract.py
    - backend/tests/api/test_trade_routes.py
  modified:
    - backend/app/api/__init__.py
    - backend/app/api/portfolio.py
    - backend/app/main.py

key-decisions:
  - "require_same_origin also rejects an Origin when the request has no Host header, so an empty netloc cannot match an empty host"
  - "FINALLY_ALLOWED_ORIGINS entries are stripped, lower-cased and lose a trailing slash, then compared by exact match; read per request"
  - "The trade route takes Portfolio as Annotated[Portfolio, Depends(get_portfolio)], which keeps ruff's B008 clean without a config change"
  - "A wrong method on a known /api path returns JSON 404, not 405, because the catch-all accepts every method (RESEARCH Pitfall 8)"

patterns-established:
  - "Pattern: guarded mutating route = @router.post(..., dependencies=[Depends(require_same_origin)]) plus Annotated Portfolio dependency"
  - "Pattern: domain errors raised by services become status codes only in app/api/errors.py"

requirements-completed: [FOUND-01, FOUND-05, PORT-06, PORT-02]

coverage:
  - id: D1
    description: "Every /api error is JSON {\"detail\": str}: flattened 422s in field order, empty and malformed bodies, non-ASCII tickers, JSON 404 for unknown paths and wrong methods even with Accept text/html, generic 500 without exception text"
    requirement: FOUND-01
    verification:
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_several_errors_are_joined_in_field_order"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_empty_body_is_required"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_malformed_json_body"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_non_ascii_ticker_detail_is_a_string"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_wrong_method_on_a_known_path_is_json_404"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_unexpected_error_is_a_generic_500"
        status: pass
    human_judgment: false
  - id: D2
    description: "Trade route returns 400 for insufficient cash/shares and no cached price, 422 for every malformed quantity, side, ticker and extra key, and accepts 0.0001 and the 4-dp 12345678.1234"
    requirement: PORT-06
    verification:
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_malformed_trades_are_422"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_non_json_encoder_quantities_are_422"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_insufficient_cash"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_large_four_decimal_quantity_passes_validation"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_buy_then_sell_return_the_trade_shape"
        status: pass
    human_judgment: false
  - id: D3
    description: "D-01: a foreign or null Origin gets 403 Cross-origin request rejected and writes no trade; same-origin, header-less and FINALLY_ALLOWED_ORIGINS requests pass; reads are unguarded"
    requirement: PORT-02
    verification:
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_cross_origin_trade_is_rejected_and_changes_nothing"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_same_origin_trade_is_allowed"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_configured_origin_is_allowed"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_trade_routes.py#test_reads_are_not_guarded"
        status: pass
    human_judgment: false
  - id: D4
    description: "A frontend build is served at / with /api/* answering JSON first; traversal never escapes the build; no build or a missing FINALLY_STATIC_DIR gives an API-only app; app INFO logs have one idempotent handler"
    requirement: FOUND-05
    verification:
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_frontend_is_served_at_the_root"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_api_routes_win_over_the_frontend"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_path_traversal_never_leaves_the_build"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_missing_configured_static_dir_does_not_raise"
        status: pass
      - kind: unit
        ref: "backend/tests/api/test_http_contract.py#test_app_logger_has_one_info_handler"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-15
status: complete
---

# Phase 1 Plan 05: HTTP Error Contract, Same-Origin Guard and Static Serving Summary

**One `{"detail": str}` error format via `install_error_handlers`, a `/api/{path:path}` JSON 404 catch-all, the D-01 `require_same_origin` 403 guard on the trade route, and a `create_app()` factory that serves a frontend build at `/` only when `index.html` exists and makes `app.*` INFO logs visible.**

## Performance

- **Duration:** about 4 min, measured from the recorded start after context loading
- **Started:** 2026-12-15T15:34:17Z
- **Completed:** 2026-12-15T15:37:50Z
- **Tasks:** 3
- **Files modified:** 10 (7 created, 3 modified)

## Accomplishments
- Validation errors are one string, `field: message` joined with `; ` in field order, with "Value error, " stripped; empty bodies say "Request body is required", malformed JSON "Request body is not valid JSON"
- Rejected trades now return 400 (01-01 surfaced them as 500); unexpected errors return 500 "Internal server error" with no exception text, and the next request is served normally
- `/api/health` moved to `app/api/system.py`; unknown `/api` paths and wrong methods return JSON 404 even for `Accept: text/html`
- D-01 Origin guard: foreign and `null` Origins get 403 before the handler runs, so nothing is written; `FINALLY_ALLOWED_ORIGINS` opts in a dev-server origin without a code change
- `create_app(static_dir)` mounts `app.frontend("/")` after every API route and only when a build exists; `resolve_static_dir` checks `FINALLY_STATIC_DIR`, `backend/static`, `frontend/out`
- `configure_logging()` attaches one INFO handler to the `app` logger, so the database path, market source and frontend choice reach stderr under uvicorn
- Suite: 169 baseline + 48 new = 217 passed; `ruff check` and `ruff format --check` clean

## Task Commits

1. **Task 1: One error format and the /api JSON 404 catch-all (FOUND-01)** - RED `6b7fb9e` (test), GREEN `31041f1` (feat)
2. **Task 2: Same-origin guard and trade status codes (D-01, PORT-06)** - RED `e92e12a` (test), GREEN `9a06eed` (feat)
3. **Task 3: Static frontend serving and visible app logs (FOUND-05)** - RED `9d29466` (test), GREEN `7cd5b56` (feat)

No refactor commits were needed.

## TDD Evidence

- **Task 1 RED:** `tests.api.test_http_contract#test_empty_body_is_required` failed on the detail-shape assertion (FastAPI's list `detail`). Classifier: RED_EVIDENCE_OK. Semantic assessment: the target ran and failed on the planned behavior. The unknown-path tests already passed (no frontend mounted yet, router 404s were JSON); they guard the catch-all once Task 3 mounts a frontend.
- **Task 2 RED:** `test_cross_origin_trade_is_rejected_and_changes_nothing[https://evil.example]` failed with 200 != 403. Classifier: RED_EVIDENCE_OK. The 400/422 cases already passed because Task 1's handlers cover them; only the D-01 guard was red.
- **Task 3 RED:** the first run failed at collection with an ImportError of `configure_logging` (INVALID_RED, not used). The name was moved into the test body, and the rerun failed `test_frontend_is_served_at_the_root` on its status assertion (404 JSON, no frontend mounted). Classifier: RED_EVIDENCE_OK.

## Files Created/Modified
- `backend/app/api/errors.py` - `_flatten` and `install_error_handlers`
- `backend/app/api/system.py` - `GET /api/health`, `api_not_found` catch-all
- `backend/app/api/deps.py` - state accessors, `ALLOWED_ORIGINS_ENV`, `require_same_origin`
- `backend/app/api/__init__.py` - includes the system router; exports `api_not_found`
- `backend/app/api/portfolio.py` - trade route guarded and given `Portfolio` via `Depends`
- `backend/app/main.py` - `create_app`, `resolve_static_dir`, `configure_logging`, `_BACKEND_ROOT`, `log`; helpers moved out
- `backend/tests/api/conftest.py` - `running_app`, `client`, `frozen_cache`
- `backend/tests/api/test_http_contract.py` - error contract, static serving, logging
- `backend/tests/api/test_trade_routes.py` - trade status codes and Origin guard

## Decisions Made
- `require_same_origin` requires a non-empty `Host`, so a malformed Origin with an empty netloc cannot match a missing Host.
- Allowed origins are normalized (strip, lower-case, drop trailing `/`) and compared exactly, read per request.
- `Annotated[Portfolio, Depends(get_portfolio)]` instead of a `Depends()` default: ruff's B008 is active, and Annotated is FastAPI's recommended form. Later routes should do the same.
- Wrong method on a known `/api` path stays a JSON 404 (RESEARCH Pitfall 8; PLAN.md does not specify 405).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Annotated dependency instead of a `Depends()` default**
- **Found during:** Task 2
- **Issue:** The plan's `portfolio: Portfolio = Depends(get_portfolio)` fails ruff B008, which the plan's verification requires to pass
- **Fix:** `portfolio: Annotated[Portfolio, Depends(get_portfolio)]`, same behavior
- **Files modified:** backend/app/api/portfolio.py
- **Verification:** ruff check clean; trade route tests pass
- **Committed in:** 9a06eed

**2. [Rule 2 - Missing Critical] Empty-Host check in the Origin guard**
- **Found during:** Task 2
- **Issue:** Comparing `netloc == host` alone would accept an Origin like `http://` when the request carries no Host header
- **Fix:** Same-host match also requires a non-empty Host
- **Files modified:** backend/app/api/deps.py
- **Verification:** all Origin tests pass
- **Committed in:** 9a06eed

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 missing critical)
**Impact on plan:** Both keep the planned behavior; no scope creep.

## Issues Encountered
- Task 3's first RED run was an INVALID_RED (module-level ImportError). Fixed by referencing `app_main.configure_logging` inside the test body before recording evidence.

## User Setup Required

None - no external service configuration required. Optional: `FINALLY_ALLOWED_ORIGINS=http://localhost:3000` lets a Next.js dev server on another port call mutating routes.

## Next Phase Readiness
- Plans 01-02/01-03/01-06 can add watchlist, reset and portfolio routes: add each mutating route with `dependencies=[Depends(require_same_origin)]` and `Annotated[Portfolio, Depends(get_portfolio)]`, and use the `tests/api` fixtures. `NotOnWatchlist` already maps to 404.
- New API routers must be included in `api_router` (before `api_not_found`), never after it.
- Phase 3 chat POST reuses `require_same_origin`.

## Self-Check: PASSED

- All 7 created files exist; all 6 task commits (6b7fb9e, 31041f1, e92e12a, 9a06eed, 9d29466, 7cd5b56) are ancestors of HEAD; evaluation-scope resolves the plan's commits.
- Acceptance criteria re-run: every grep count meets its EXPECT; `pytest -q tests` 217 passed; `ruff check app tests` and `ruff format --check app tests` clean.

---
*Phase: 01-backend-trading-api*
*Completed: 2026-12-15*
