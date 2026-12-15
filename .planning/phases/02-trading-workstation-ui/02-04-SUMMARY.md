---
phase: 02-trading-workstation-ui
plan: 04
subsystem: api
tags: [fastapi, asgi, security-headers, clickjacking, sse, nextjs, docs]

requires:
  - phase: 02-trading-workstation-ui
    provides: "Plan 02-01: frontend scaffold, dev proxy with compress: false, static export served by FastAPI"
provides:
  - "SecurityHeadersMiddleware and SECURITY_HEADERS (backend/app/api/headers.py)"
  - "X-Frame-Options, CSP frame-ancestors 'none', nosniff and no-referrer on every backend response, the SSE stream and unhandled 500s included"
  - "frontend/README.md: dev loop, production-faithful check, compress and allowed-origins notes"
affects: [02-trading-workstation-ui, packaging, e2e]

actuals:
  tokens: 2300
  tasks: 2
  commits: 2
plan_head_before: 4d4ba07f6aeafcc69c72c3b1f30cd1d5975381e5
plan_head_after: f524be22cbcd614caf01d1ea737d0089593033aa

tech-stack:
  added: []
  patterns:
    - "Pure ASGI middleware that edits only http.response.start, so streaming bodies are never buffered"
    - "Responses sent by Starlette's outermost error middleware set security headers themselves"

key-files:
  created:
    - backend/app/api/headers.py
  modified:
    - backend/app/main.py
    - backend/app/api/errors.py
    - backend/tests/api/test_http_contract.py
    - frontend/README.md

key-decisions:
  - "The catch-all 500 handler passes SECURITY_HEADERS itself, because Starlette sends that response from outside every user middleware"
  - "The middleware uses setdefault, so a route that sets its own value for one of the four headers keeps it"

patterns-established:
  - "Security headers: add new response-wide headers to SECURITY_HEADERS in backend/app/api/headers.py; tests assert them via assert_security_headers"

requirements-completed: [UI-01]

coverage:
  - id: D1
    description: "Every backend response (static page, JSON, 404, unhandled 500, live SSE stream) carries X-Frame-Options DENY, CSP frame-ancestors 'none', nosniff and no-referrer"
    requirement: UI-01
    verification:
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_security_headers_on_every_response"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_security_headers_on_the_price_stream"
        status: pass
      - kind: integration
        ref: "backend/tests/api/test_http_contract.py#test_unexpected_error_is_a_generic_500"
        status: pass
      - kind: unit
        ref: "backend/tests/api/test_http_contract.py#test_security_headers_constant_matches_the_contract"
        status: pass
    human_judgment: false
  - id: D2
    description: "frontend/README.md documents the two-terminal dev loop, why compress: false and FINALLY_ALLOWED_ORIGINS exist, never setting that variable in Docker, and the build-restart-open check on port 8000"
    requirement: UI-01
    verification:
      - kind: other
        ref: "grep gate from Task 2 <verify> (allowed-origins command, dev command, compress note, port 8000 URL)"
        status: pass
    human_judgment: true
    rationale: "The plan's human-check: running both servers and watching live prices in a real browser needs local port binding and DevTools, which the agent sandbox blocks; jsdom cannot show proxy buffering"

duration: 3min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 04: Security Headers and Frontend Dev Docs Summary

**Pure-ASGI SecurityHeadersMiddleware puts anti-framing, nosniff and no-referrer headers on every backend response without buffering the SSE price stream, and frontend/README.md documents the dev loop and the backend-served production check**

## Performance

- **Duration:** about 3 min of execution (timer started after the context reads)
- **Started:** 2026-12-15T19:47:54Z
- **Completed:** 2026-12-15T19:50:15Z
- **Tasks:** 2
- **Files modified:** 5 (1 created, 4 modified)

## Accomplishments

- `SecurityHeadersMiddleware` adds `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` to every HTTP response. It touches only `http.response.start`, so the endless SSE body passes through unchanged.
- The tests cover the static page, `/api/health`, the JSON 404, the unhandled 500 and the live price stream. With the middleware line removed, the two new header tests fail.
- `frontend/README.md` replaces the create-next-app text with the two-terminal dev loop, the reasons for `compress: false` and `FINALLY_ALLOWED_ORIGINS`, the rule never to set that variable in Docker, the build-restart-open check on http://127.0.0.1:8000, and sandbox notes.

## Task Commits

1. **Task 1: Anti-framing and nosniff headers on every response, the price stream included** - `52e2dfe` (feat)
2. **Task 2: The documented dev loop and production-faithful check in frontend/README.md** - `f524be2` (docs)

**Plan metadata:** this SUMMARY commit (docs)

## Files Created/Modified

- `backend/app/api/headers.py` - `SECURITY_HEADERS` and the pure-ASGI `SecurityHeadersMiddleware`
- `backend/app/main.py` - `create_app` adds the middleware right after `install_error_handlers(app)`
- `backend/app/api/errors.py` - the catch-all 500 handler sends the security headers itself
- `backend/tests/api/test_http_contract.py` - `assert_security_headers` helper and header tests for static, JSON, 404, 500 and SSE responses
- `frontend/README.md` - dev loop, production-faithful check, compress and allowed-origins notes

## Decisions Made

- The middleware uses `MutableHeaders.setdefault`, so a response that already sets one of the four headers keeps its own value (the plan's "gains any of the four headers it does not already have").
- `message.setdefault("headers", [])` comes before `MutableHeaders(scope=message)`, because `headers` is optional in an ASGI `http.response.start` message and Starlette's constructor indexes it directly.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Security headers on unhandled 500 responses**
- **Found during:** Task 1
- **Issue:** The must-have says every response, errors included, carries the headers. Starlette registers the `Exception` handler on its outermost `ServerErrorMiddleware`, which sends the 500 outside every user middleware. A probe confirmed it: a 500 had no `X-Frame-Options`.
- **Fix:** `_unexpected` in `backend/app/api/errors.py` passes `dict(SECURITY_HEADERS)` as the response headers, with a comment explaining why. `test_unexpected_error_is_a_generic_500` now also asserts the four headers.
- **Files modified:** `backend/app/api/errors.py` (outside the plan's `files_modified`; the wave's sibling plans are frontend-only, so there is no overlap), `backend/tests/api/test_http_contract.py`
- **Verification:** the full backend suite passes (318 tests); ruff check and format --check are clean
- **Committed in:** `52e2dfe` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** Needed for the plan's own "every response" truth. No scope creep.

## Issues Encountered

None.

## Verification

- `cd backend && .venv/bin/python -m pytest -q tests` - 318 passed
- `.venv/bin/ruff check app tests` - all checks passed; `.venv/bin/ruff format --check app tests` - 60 files already formatted
- Task 2 README gate - passed
- Acceptance greps: `class SecurityHeadersMiddleware` 1, `add_middleware(SecurityHeadersMiddleware)` 1, non-comment `BaseHTTPMiddleware` 0, `def test_security_headers_on_the_price_stream` 1, `FINALLY_ALLOWED_ORIGINS` 3, `compress: false` 2, `npm --prefix frontend run build` 1

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Later plans' human checks can follow `frontend/README.md` for the dev loop and the port-8000 check.
- End-of-phase human check (from Task 2): run both dev-loop commands, open http://127.0.0.1:3000, and confirm `/api/stream/prices` events arrive about every 500 ms with no `Content-Encoding: gzip` and the prices update live. Then build, restart the backend, open http://127.0.0.1:8000, and confirm the stream and the `X-Frame-Options: DENY` header.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

Files found: backend/app/api/headers.py, frontend/README.md, this SUMMARY. Commits found on HEAD: 52e2dfe, f524be2.
