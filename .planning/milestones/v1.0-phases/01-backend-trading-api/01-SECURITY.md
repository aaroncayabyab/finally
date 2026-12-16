---
phase: "01"
slug: "backend-trading-api"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-15"
---

# Phase 01 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| HTTP client → /api/portfolio/trade, /api/watchlist | Untrusted JSON bodies and path tickers | ticker, side, quantity (untrusted input) |
| Any web page in the browser → 127.0.0.1:8000 | Cross-site requests can reach the unauthenticated API | state-changing requests (trade, watchlist, reset) |
| Event loop → worker thread | Database units of work run off the loop | portfolio rows, price maps |
| Process → SQLite file | Location from FINALLY_DB_PATH or the Docker/checkout default | all user state |
| Massive API → poller → logs | Untrusted response bodies reach the logs | provider error text; API key must not leak |
| Cache → SSE clients | One shared serialized event per tick | public price data |
| HTTP client → static file serving | Untrusted paths map onto the build directory | static files |
| Background tasks → SQLite | Long-lived writers that permanently delete snapshot rows | portfolio_snapshots |
| PyPI → uv.lock | Dependency metadata refresh | package pins |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-01-01 | Tampering | Portfolio.trade / trading.apply_trade | high | mitigate | `transaction()` uses `BEGIN IMMEDIATE` (app/database) plus the Portfolio `asyncio.Lock`; overlapping-buy test in tests/services/test_concurrency.py | closed |
| T-01-02 | Tampering | SQL in trading.py and database helpers | high | mitigate | `?`-parameterized SQL; the only f-string SQL is `PRAGMA user_version = {int:d}` and `DELETE FROM {table}` over the fixed `_RESET_TABLES` tuple; tickers pass `normalize_ticker`/`Ticker` in app/api | closed |
| T-01-03 | Tampering | Money and quantity arithmetic | medium | mitigate | Decimal quantize with `ROUND_HALF_UP` in app/services | closed |
| T-01-04 | Information disclosure | Test runs vs the developer database | low | mitigate | Autouse `isolate_db` fixture in tests/conftest.py; `FINALLY_DB_PATH` override | closed |
| T-01-05 | Denial of service | Event loop during DB work | medium | mitigate | Every unit of work runs in `asyncio.to_thread` (app/services/portfolio.py) | closed |
| T-01-06 | Information disclosure | massive_source log calls | medium | mitigate | `_provider_error` truncates body text; key in Authorization header; tests assert "test-key" never logged | closed |
| T-01-07 | Denial of service | price_events per-client serialization | low | mitigate | One `json.dumps` per version memo in app/market/stream.py | closed |
| T-01-08 | Repudiation | Blended 401/403 log message | low | mitigate | Distinct auth/entitlement/rate-limit messages with caplog tests | closed |
| T-01-09 | Denial of service | run_periodic | medium | mitigate | app/tasks/periodic.py catches `Exception`, sleeps a full interval, lets CancelledError propagate | closed |
| T-01-10 | Tampering | keep_ids deletion set | medium | mitigate | Tier, boundary, tie, idempotence and nesting tests for `keep_ids` | closed |
| T-01-11 | Tampering | Cash/share check under concurrency | high | mitigate | Thread-level test bypassing the asyncio lock in tests/services/test_concurrency.py | closed |
| T-01-12 | Denial of service | Event loop during database work | medium | mitigate | Loop probe during a slow unit of work in tests/services/test_concurrency.py | closed |
| T-01-13 | Tampering | Sub-cent rounding of tiny trades | low | accept | See Accepted Risks Log | closed |
| T-01-14 | Tampering | POST /api/portfolio/trade and mutating routes | high | mitigate | `require_same_origin` dependency; foreign-Origin tests in tests/api | closed |
| T-01-15 | Information disclosure | Unhandled exceptions | medium | mitigate | Generic handler returns "Internal server error"; test asserts no Traceback in body | closed |
| T-01-16 | Information disclosure | Static frontend serving | medium | mitigate | FastAPI `app.frontend` (only when the build exists); traversal test in tests/api/test_http_contract.py asserts pyproject.toml is never served. Note: `app.frontend` exposes no `follow_symlink` option, so symlink policy is the framework default | closed |
| T-01-17 | Spoofing | HTML 404 pages under /api | low | mitigate | `/api/{path:path}` JSON catch-all registered after API routes | closed |
| T-01-18 | Elevation of privilege | FINALLY_ALLOWED_ORIGINS | low | accept | See Accepted Risks Log | closed |
| T-01-19 | Tampering | POST /api/watchlist, DELETE /api/watchlist/{ticker} | high | mitigate | `require_same_origin` on both routes (app/api/watchlist.py), foreign-Origin test | closed |
| T-01-20 | Tampering | Ticker in DELETE path and POST body | medium | mitigate | `normalize_ticker` before SQL; parameterized queries | closed |
| T-01-21 | Denial of service | Unbounded watchlist growth | low | accept | See Accepted Risks Log | closed |
| T-01-22 | Tampering | POST /api/portfolio/reset | high | mitigate | `require_same_origin` (app/api/portfolio.py); 403 test in tests/api/test_reset_history.py | closed |
| T-01-23 | Tampering | Snapshot cleanup deletions | medium | mitigate | Deletes only ids outside `keep_ids` from `portfolio_snapshots` in one transaction; second-run-deletes-0 test | closed |
| T-01-24 | Denial of service | Background loops at startup and shutdown | medium | mitigate | Tasks cancelled and awaited before `source.stop()` in app/main.py; lifespan test asserts no asyncio ERROR record | closed |
| T-01-SC | Tampering | Package installs / `uv lock` refresh | medium | mitigate | No new packages; pins gated; `uv lock --check` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-01 | T-01-13 | 0.0001 shares under $50 rounds to $0.00 cost; simulated money, symmetric half-up rounding, PLAN.md 4-dp rule kept as specified | plan 01-04 (plan-time decision) | 2026-12-15 |
| AR-02 | T-01-18 | FINALLY_ALLOWED_ORIGINS is opt-in, empty by default, exact-match only | plan 01-05 (plan-time decision) | 2026-12-15 |
| AR-03 | T-01-21 | No watchlist cap this phase; server binds 127.0.0.1 for a single local user | plan 01-06 (locked decision) | 2026-12-15 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-15 | 25 | 25 | 0 | gsd-secure-phase (L1 grep verification, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-15
