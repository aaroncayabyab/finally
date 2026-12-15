---
phase: 01-backend-trading-api
verified: 2026-12-15T18:40:00Z
status: human_needed
score: 5/5 must-haves verified
covered_files: [".planning/phases/01-backend-trading-api/01-01-PLAN.md",".planning/phases/01-backend-trading-api/01-01-SUMMARY.md",".planning/phases/01-backend-trading-api/01-02-PLAN.md",".planning/phases/01-backend-trading-api/01-02-SUMMARY.md",".planning/phases/01-backend-trading-api/01-03-PLAN.md",".planning/phases/01-backend-trading-api/01-03-SUMMARY.md",".planning/phases/01-backend-trading-api/01-04-PLAN.md",".planning/phases/01-backend-trading-api/01-04-SUMMARY.md",".planning/phases/01-backend-trading-api/01-05-PLAN.md",".planning/phases/01-backend-trading-api/01-05-SUMMARY.md",".planning/phases/01-backend-trading-api/01-06-PLAN.md",".planning/phases/01-backend-trading-api/01-06-SUMMARY.md",".planning/phases/01-backend-trading-api/01-07-PLAN.md",".planning/phases/01-backend-trading-api/01-07-SUMMARY.md",".planning/phases/01-backend-trading-api/01-08-PLAN.md",".planning/phases/01-backend-trading-api/01-08-SUMMARY.md","backend/app/__init__.py","backend/app/api/__init__.py","backend/app/api/deps.py","backend/app/api/errors.py","backend/app/api/portfolio.py","backend/app/api/schemas.py","backend/app/api/system.py","backend/app/api/watchlist.py","backend/app/database/__init__.py","backend/app/database/schema.sql","backend/app/errors.py","backend/app/main.py","backend/app/market/__init__.py","backend/app/market/__main__.py","backend/app/market/cache.py","backend/app/market/demo.py","backend/app/market/factory.py","backend/app/market/interface.py","backend/app/market/massive_source.py","backend/app/market/models.py","backend/app/market/seeds.py","backend/app/market/simulator.py","backend/app/market/stream.py","backend/app/market/tickers.py","backend/app/services/__init__.py","backend/app/services/portfolio.py","backend/app/services/pricing.py","backend/app/services/snapshots.py","backend/app/services/trading.py","backend/app/services/valuation.py","backend/app/tasks/__init__.py","backend/app/tasks/periodic.py","backend/pyproject.toml","backend/tests/api/test_trade_routes.py","backend/tests/services/test_trading.py","backend/uv.lock"]
covered_digest: "v4:sha256:5482628a7cdd8e207eef59e5935a26f96868b37d5184da86554bb4c8a61369b9"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 4/5
  gaps_closed:
    - "Trade rejections return 400 or 422 and never 500 (CR-01: quantity >= 1e24 returned 500)"
  gaps_remaining: []
  regressions: []
human_verification:
  - test: "Decision D-1 (formerly review WR-01, cent-rounding drift): accept or fix per-trade cent rounding of cash"
    expected: "Either record the drift as accepted (extends AR-01 / T-01-13 in 01-SECURITY.md) or schedule keeping cash at 6 decimals so total value is invariant under a trade"
    why_human: "A product/accounting policy call. Plan 01-04 specifies cent rounding explicitly, so it does not break a must-have, but it contradicts PLAN.md section 7's remark that trades do not change total value (up to about half a cent per trade, only with tiny fractional quantities)"
  - test: "Decision D-2 (review WR-02, DNS rebinding past the same-origin guard): add a Host allowlist or accept the residual risk"
    expected: "Either a decision to add a Host allowlist (localhost, 127.0.0.1, [::1], plus FINALLY_ALLOWED_ORIGINS hosts) or an explicit acceptance"
    why_human: "Security-posture trade-off on an approved deviation (D-01) that is not in PLAN.md. Classic cross-origin CSRF is blocked; a rebinding page that controls the Host header is not"
  - test: "Decision D-3 (new review WR-01): where to settle the Portfolio.trade contract for the Phase 3 chat executor"
    expected: "Either correct the Portfolio.trade docstring now to say callers must pass TradeRequest-validated input, or harden apply_trade to reject zero, negative, NaN and over-precise quantities, or carry it explicitly into the Phase 3 plan (CHAT-04). My recommendation: fix the docstring now (one comment) and carry the validation requirement into Phase 3 planning"
    why_human: "The code path is unreachable in Phase 1 (only POST /api/portfolio/trade calls Portfolio.trade, behind TradeRequest), so no must-have is affected. The choice is about which phase owns the contract, and the docstring currently invites a Phase 3 implementer to skip validation"
---

# Phase 1: Backend Trading API Verification Report

**Phase Goal:** A user (or script) can trade, manage the watchlist, reset the account and read portfolio history over HTTP. Every PLAN.md §7-8 rule is enforced by one shared service layer, and the price stream keeps ticking throughout.
**Verified:** 2026-12-15T18:40:00Z
**Status:** human_needed
**Re-verification:** Yes, after gap closure plan 01-08

## Summary

The one gap from the first report (CR-01, quantity of 1e24 or more returned HTTP 500) is closed in the code, and I confirmed it by driving the real app, not by reading SUMMARY.md. All five ROADMAP success criteria are now verified and nothing regressed. All 26 phase requirements are satisfied.

The status is `human_needed` only because three decisions are outstanding and the verification rules do not allow `passed` while human items exist. None is a must-have failure and none blocks the phase goal. Two are carried over unchanged from the first report (cent-rounding drift, DNS rebinding). The third is the new incremental-review warning (WR-01 in 01-REVIEW.md), which I weigh below.

## Gap-closure verification (CR-01)

Production diff of plan 01-08 is three files (`schemas.py`, `trading.py`, `portfolio.py`, +22/-5 lines). I read each.

| Check | Evidence | Status |
|-------|----------|--------|
| Cap defined once and shared | `trading.py:27` `MAX_QUANTITY = 1_000_000_000` (int); `schemas.py:8` imports it | ✓ |
| HTTP layer bound | `schemas.py:25` `Field(gt=0, le=MAX_QUANTITY, allow_inf_nan=False, strict=True)` | ✓ |
| Service layer guard | `trading.py:77-78` first statement of `apply_trade` raises `TradeRejected` before the account read or any Decimal multiply | ✓ |
| Live probe, buy and sell at 1e9, 999999999.9999 | 400 `Insufficient cash` / `Insufficient shares` (reaches the cash and share checks, no crash) | ✓ |
| Live probe, buy and sell at 1000000000.0001, 1e20, 5e23, 1e24, 1e30, integer 10**24, 1e308 | 422 `{"detail": "quantity: Input should be less than or equal to 1000000000"}`, never 500 | ✓ |
| Live probe, 0, -1, 0.00001, `"1e24"` string, null | 422 | ✓ |
| Service-level probe: `Portfolio.trade(..., Decimal("1e24"))` buy and sell | `TradeRejected` (`Insufficient cash` / `Insufficient shares`); a normal buy right after succeeds, so the lock and transaction were released | ✓ |
| Regression tests exist and pass | `test_malformed_trades_are_422[oversize-*]`, `test_oversize_quantity_is_422_naming_the_quantity`, `test_quantity_at_the_cap_passes_validation`, `test_oversize_quantity_is_rejected_before_decimal_arithmetic`, `test_quantity_one_step_above_the_cap_is_rejected_even_with_cash`, `test_portfolio_rejects_an_oversize_quantity_and_stays_usable` | ✓ |

The first report asked for both layers (422 at the schema, `TradeRejected` in the service). Both are present.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria, the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Buy/sell via `POST /api/portfolio/trade` at the cent-rounded cached price; `GET /api/portfolio` shows correct cash, quantity, weighted avg cost, unrealized P&L; a position disappears at zero; rejections are 400 (cash/shares/no price) or 422 (ticker/side/quantity); every error including unknown `/api/*` has a `{"detail": str}` body | ✓ VERIFIED (was ✗ partial) | Re-probed live: buy 10 AAPL @190.00 -> cash 8100.0, portfolio qty 10, avg 190.0, P&L 0.0, total 10000.0; sell 10 -> 200 and positions `[]`. Oversize quantities now 422/400 as tabulated above, never 500. Unknown `/api/nope` with `Accept: text/html` -> JSON `{"detail":"Not Found"}`. Earlier probes (400 no price for ZZZZ, 422 for bad ticker/side) covered by the passing suite |
| 2 | Add a normalized ticker (duplicate no-op), remove one (204 or 404); new ticker streams immediately; held ticker keeps streaming after removal | ✓ VERIFIED | Re-probed: `POST " pypl "` -> `{"ticker":"PYPL","price":125.64,...}`; `DELETE` -> 204 then 404. Held-ticker tests (`PORT-08`) in the suite pass; no code in this area changed in 01-08 |
| 3 | Reset returns $10,000, no positions, default watchlist in PLAN order, one snapshot; history <= 500 time-spaced points; snapshots every 60 s and after each trade; skipped on unpriced holding; cleanup thins by tier and is idempotent | ✓ VERIFIED | Re-probed reset: `{cash_balance 10000.0, positions []}`; history had 2 points after buy + sell (one per trade). Snapshot, history and cleanup tests pass; those modules are untouched since the first verification |
| 4 | Overlapping trades never both pass the same check; SSE keeps ticking while trades/resets/snapshots run and serializes each tick once | ✓ VERIFIED | Concurrency, loop-gap and shared-serialization tests pass in the full suite (315 passed). `Portfolio.trade` lock/transaction structure unchanged; the new guard raises before the transaction does any work and a test confirms the lock is released afterwards |
| 5 | Runtime deps only (no `rich`), with or without a frontend build; `/api/*` takes precedence; DB path configurable and tests never touch `db/finally.db`; invalid Massive key logged as auth/config error | ✓ VERIFIED | No change since first verification; `test_server_modules_import_without_rich` and the Massive logging tests pass; `db/` still holds only `.gitkeep` |

**Score:** 5/5 roadmap truths verified (0 present, behavior-unverified).

### Plan-level truths and regression check

All plan-level truths from the first report (01-01 through 01-07) were re-checked by the full suite and are unchanged. The diff of 01-08 touches only the trade-quantity path. Plan 01-08's own truths (cap shared, 422 at HTTP, `TradeRejected` in service, boundary values on each side) are verified above.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `backend/app/services/trading.py` | ✓ VERIFIED (was DEFECT) | `MAX_QUANTITY` plus first-statement guard; arithmetic unchanged for in-range input |
| `backend/app/api/schemas.py` | ✓ VERIFIED (was missing bound) | `le=MAX_QUANTITY` present |
| `backend/app/services/portfolio.py` | ✓ VERIFIED | Docstring updated (see D-3 on its wording); logic unchanged |
| All other artifacts from the first report | ✓ VERIFIED | Unchanged |

### Key Link Verification

Unchanged and still WIRED: `api/portfolio.py:28` -> `Portfolio.trade` -> `_trade_unit` -> `apply_trade` (`portfolio.py:136`). `schemas.py` -> `trading.MAX_QUANTITY` import (no circular import: the full suite and live app both start).

### Data-Flow Trace (Level 4)

Re-probed `GET /api/portfolio` after a trade: values change with the trade (cash 10000 -> 8100, position appears and then disappears). `GET /api/portfolio/history` grew by one row per trade. ✓ FLOWING. Other flows unchanged.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full suite | `cd backend && .venv/bin/python -m pytest -q` | 315 passed | ✓ PASS |
| Lint / format | `ruff check .`, `ruff format --check .` | clean, 59 files formatted | ✓ PASS |
| Oversize quantity over HTTP | scratch `TestClient` probe, both sides, 9 magnitudes | 400 at the cap, 422 above it, no 500 | ✓ PASS |
| Oversize quantity at service layer | scratch `Portfolio.trade` probe with `Decimal("1e24")` | `TradeRejected`, next trade succeeds | ✓ PASS |

### Probe Execution

Step 7c: SKIPPED. No `probe-*.sh` scripts exist or are declared by the plans.

### Requirements Coverage

Every ID in the phase list appears in at least one plan's `requirements:` frontmatter (01-01 to 01-08), and `REQUIREMENTS.md` maps exactly these 26 IDs to Phase 1. No orphans.

| Requirement | Source Plan(s) | Status |
|-------------|----------------|--------|
| FIX-01 | 01-01 | ✓ SATISFIED |
| FIX-02, FIX-03, FIX-04 | 01-02 | ✓ SATISFIED |
| FOUND-01 | 01-05 | ✓ SATISFIED |
| FOUND-02 | 01-01, 01-04, 01-07 | ✓ SATISFIED |
| FOUND-03 | 01-01, 01-04 | ✓ SATISFIED |
| FOUND-04 | 01-01 | ✓ SATISFIED |
| FOUND-05 | 01-05 | ✓ SATISFIED |
| FOUND-06 | 01-01, 01-06, 01-07 | ✓ SATISFIED |
| PORT-01 | 01-06 | ✓ SATISFIED |
| PORT-02 | 01-01, 01-04, 01-05, 01-08 | ✓ SATISFIED |
| PORT-03, PORT-04, PORT-05 | 01-01, 01-04 | ✓ SATISFIED |
| PORT-06 | 01-04, 01-05, 01-08 | ✓ SATISFIED (was BLOCKED partial; now 400/422 for every quantity, including 1e24+) |
| PORT-07 | 01-07 | ✓ SATISFIED |
| PORT-08 | 01-06 | ✓ SATISFIED |
| WATCH-01 to WATCH-04 | 01-06 | ✓ SATISFIED |
| SNAP-01 | 01-03, 01-07 | ✓ SATISFIED |
| SNAP-02 | 01-06, 01-07 | ✓ SATISFIED |
| SNAP-03, SNAP-04 | 01-03, 01-07 | ✓ SATISFIED |

Housekeeping for the orchestrator: the traceability rows for all 26 IDs in `REQUIREMENTS.md` still read `Gaps Found` (reverted after the first report). They can now move to Complete.

### Anti-Patterns Found

No `TBD`, `FIXME` or `XXX` markers in the files changed by 01-08 or elsewhere in `backend/app`. No stubs. No hardcoded-empty data flowing to responses.

### Code-review findings weighed against the contract

The incremental review (01-REVIEW.md) reports 0 critical, 1 warning, 2 info, and confirms CR-01 resolved. I reproduced its probes independently.

| ID | Reproduced | Affects the phase goal? | Verdict |
|----|-----------|--------------------------|---------|
| WR-01 (new): `Portfolio.trade` docstring says the Phase 3 chat executor may skip `TradeRequest`, but `apply_trade` guards only the upper bound | Yes. At the service layer, `Decimal("-100")` buy is accepted and raises cash from 9,810.00 to 28,810.00; zero and NaN raise `InvalidOperation` | **No.** The only caller of `Portfolio.trade` in the codebase is `api/portfolio.py:28`, behind `TradeRequest` (gt=0, finite, 4 dp, le cap). Phase 1's goal is HTTP-level, and over HTTP every one of these inputs is 422 (probed: 0, -1, 0.00001, non-numeric). The hazard exists only for a future non-HTTP caller. Plan 01-08's threat T-01-27 already assigns that contract to Phase 3 ("Phase 3 must validate each LLM trade with TradeRequest.model_validate"), and Phase 3 requirement CHAT-04 requires the same validation as manual trades | **WARNING, belongs to Phase 3 for the real fix.** The misleading docstring is a Phase 1 artifact, so I recommend correcting it now (decision D-3) |
| IN-01 (new): cap guarantee assumes fills below about $1e16 | Not reproduced (unreachable: simulator and Massive prices are far below that) | No | Info |
| IN-02 (new): oversize reuses "Insufficient cash/shares"; one test pins it where false | Yes, by reading | No. Deliberate choice in 01-08, true in every reachable account state | Info |

Note on `01-REVIEW-DISPOSITION.md`: the incremental review reused the ids WR-01, IN-01 and IN-02, and the disposition gate replaced the earlier open findings that carried those ids. Those earlier findings were not fixed and are not lost: the old WR-01 (cent-rounding drift) is carried here as decision D-1, and WR-02 (DNS rebinding) is carried as D-2. The old IN-01 (an exception in the post-commit price sync would 500 an already-committed write) and old IN-02 (`transaction()` ROLLBACK masking) are low-severity robustness items that I did not re-verify in this pass; they remain open and no must-have depends on them. The disposition table lists them as replaced, so consider recording them as `deferred` by hand if they should be tracked.

### Human Verification Required

These are decisions, not test failures. Details are in the frontmatter `human_verification` list.

1. **D-1, cent-rounding drift (old WR-01).** Accept per-trade cent rounding for a simulated-money portfolio piece, or keep cash at 6 decimals so total value is invariant under a trade. Reproduced earlier: 100 buys of 0.0001 AAPL at 149.99 leave cash 9999.00 and total 10000.50. Max about half a cent per trade, only with tiny fractional quantities. Plan 01-04 and `01-SECURITY.md` AR-01 / T-01-13 already accept sub-cent rounding.
2. **D-2, DNS rebinding (WR-02).** Add a `Host` allowlist or accept. `Origin: http://evil.example:8000` with `Host: evil.example:8000` passes the same-origin guard. Plain foreign origins are blocked with 403 (re-probed: 403).
3. **D-3, `Portfolio.trade` contract for Phase 3 (new WR-01).** Recommended: fix the docstring now and carry "validate each LLM trade with `TradeRequest`, map a validation error to a failed per-trade result" into the Phase 3 plan.

### Gaps Summary

No gaps. CR-01 is closed at both layers with live evidence and regression tests, the suite is green (315), lint and format are clean, and no earlier truth regressed. Phase 1 can be treated as achieved once the three decisions above are acknowledged. None needs to block Phase 2.

---

_Verified: 2026-12-15T18:40:00Z_
_Verifier: Claude (gsd-verifier)_
