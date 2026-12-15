---
phase: 01-backend-trading-api
verified: 2026-12-15T16:10:00Z
status: gaps_found
score: 4/5 must-haves verified
covered_files: [".planning/phases/01-backend-trading-api/01-01-PLAN.md",".planning/phases/01-backend-trading-api/01-01-SUMMARY.md",".planning/phases/01-backend-trading-api/01-02-PLAN.md",".planning/phases/01-backend-trading-api/01-02-SUMMARY.md",".planning/phases/01-backend-trading-api/01-03-PLAN.md",".planning/phases/01-backend-trading-api/01-03-SUMMARY.md",".planning/phases/01-backend-trading-api/01-04-PLAN.md",".planning/phases/01-backend-trading-api/01-04-SUMMARY.md",".planning/phases/01-backend-trading-api/01-05-PLAN.md",".planning/phases/01-backend-trading-api/01-05-SUMMARY.md",".planning/phases/01-backend-trading-api/01-06-PLAN.md",".planning/phases/01-backend-trading-api/01-06-SUMMARY.md",".planning/phases/01-backend-trading-api/01-07-PLAN.md",".planning/phases/01-backend-trading-api/01-07-SUMMARY.md","backend/app/__init__.py","backend/app/api/__init__.py","backend/app/api/deps.py","backend/app/api/errors.py","backend/app/api/portfolio.py","backend/app/api/schemas.py","backend/app/api/system.py","backend/app/api/watchlist.py","backend/app/database/__init__.py","backend/app/database/schema.sql","backend/app/errors.py","backend/app/main.py","backend/app/market/__init__.py","backend/app/market/__main__.py","backend/app/market/cache.py","backend/app/market/demo.py","backend/app/market/factory.py","backend/app/market/interface.py","backend/app/market/massive_source.py","backend/app/market/models.py","backend/app/market/seeds.py","backend/app/market/simulator.py","backend/app/market/stream.py","backend/app/market/tickers.py","backend/app/services/__init__.py","backend/app/services/portfolio.py","backend/app/services/pricing.py","backend/app/services/snapshots.py","backend/app/services/trading.py","backend/app/services/valuation.py","backend/app/tasks/__init__.py","backend/app/tasks/periodic.py","backend/pyproject.toml","backend/uv.lock"]
covered_digest: "v4:sha256:be0275a310b69ce9b2f1998693533a203f0b185a36f15666164412889c0e6fd6"
behavior_unverified: 0
overrides_applied: 0
gaps:
  - truth: "Trade rejections return 400 (insufficient cash or shares, no price) or 422 (bad ticker, side or quantity) and never 500 (ROADMAP SC1; PORT-06; plan 01-05 truth 'Trade rejections return 400 with Insufficient cash / Insufficient shares ...')"
    status: partial
    reason: "A well-formed quantity of 1e24 or more (buy or sell) raises decimal.InvalidOperation inside apply_trade and the API returns 500 {\"detail\":\"Internal server error\"}. Reproduced live: q=5e23 -> 400 Insufficient cash / Insufficient shares; q=1e24 and q=1e30 -> 500 for both sides. By PLAN.md §8 these requests are insufficient-cash / insufficient-shares rejections (400) or an invalid quantity (422); 500 is not in the contract. No data is written (the transaction rolls back and the lock is released), so this is a status-code contract break, not corruption."
    artifacts:
      - path: "backend/app/api/schemas.py"
        issue: "TradeRequest.quantity (line 25) has gt=0 but no upper bound, so 1e24+ passes validation"
      - path: "backend/app/services/trading.py"
        issue: "line 78: (quantity * fill).quantize(CENT, ROUND_HALF_UP) overflows the default 28-digit Decimal context for products >= ~1e26, before the buy/sell branch, so sells fail too"
    missing:
      - "Upper bound on TradeRequest.quantity (le=MAX_QUANTITY, e.g. 1_000_000_000) so the request fails as 422 before Decimal arithmetic"
      - "Second layer in apply_trade / Portfolio.trade: reject quantity > MAX_QUANTITY as TradeRejected ('Insufficient cash' for buy, 'Insufficient shares' for sell) for callers that bypass TradeRequest (the Phase 3 chat executor will reuse this path)"
      - "Regression cases in test_malformed_trades_are_422 / the trade-route tests: buy and sell with quantity=1e24"
---

# Phase 1: Backend Trading API Verification Report

**Phase Goal:** A user (or script) can trade, manage the watchlist, reset the account and read portfolio history over HTTP. Every PLAN.md §7-8 rule is enforced by one shared service layer, and the price stream keeps ticking throughout.
**Verified:** 2026-12-15T16:10:00Z
**Status:** gaps_found
**Re-verification:** No, initial verification

## Summary

The phase is substantially achieved. Trading, watchlist, reset, history, snapshots and cleanup all work over HTTP through one `Portfolio` service. I confirmed this by driving the real app through `TestClient` with a temp database and the live simulator, not by reading SUMMARY.md. The 294-test suite passes and `ruff check` / `ruff format --check` are clean.

One defect breaks a stated contract. Code-review finding CR-01 reproduces: a trade quantity of 1e24 or more returns **500** instead of the 400/422 required by PLAN.md §8, ROADMAP SC1 and requirement PORT-06. I count it as a gap, not a warning, because it falsifies the literal text of SC1 for a reachable input and Phase 3 will route LLM-proposed quantities through the same path. The fix is small (see Gaps).

WR-01 (cent rounding drift) and WR-02 (DNS rebinding) are real and reproduced, but neither defeats a must-have as written. They are reported below as warnings that need a human decision.

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria, the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Buy/sell via `POST /api/portfolio/trade` at the cent-rounded cached price; `GET /api/portfolio` shows correct cash, quantity, weighted avg cost, unrealized P&L; a position disappears at zero; rejections are 400 (cash/shares/no price) or 422 (ticker/side/quantity); every error including unknown `/api/*` has a `{"detail": str}` body | ✗ FAILED (partial) | Live probe: buy 10 AAPL @189.94 -> cash 8100.6; portfolio shows qty 10, avg 189.94, P&L 0.0; sell 3 then 7 -> positions `[]`, cash 10000.0. 400 "Insufficient cash" / "Insufficient shares" / "No price available for ZZZZ"; 422 for TOOLONGX, side "hold", qty 0, qty 0.00001; unknown `/api/nope` with `Accept: text/html` -> JSON 404 `{"detail":"Not Found"}`. **Fails** at quantity >= 1e24: 500 (see Gaps) |
| 2 | Add a normalized/validated ticker (duplicate is a no-op), remove one (204 or 404); a new ticker streams immediately; a held ticker keeps streaming after removal or when bought unwatched | ✓ VERIFIED | `POST " pypl "` -> 200 entry with price 125.64 immediately; duplicate -> 200 same entry; `DELETE pypl` -> 204 then 404 `"PYPL is not on the watchlist"`; bad ticker -> 422. After buy 2 PYPL then removing it from the watchlist, `"PYPL" in market_source.get_tickers()` and in the cache stayed True; after selling it dropped. AAPL bought, removed from watchlist: still priced |
| 3 | Reset returns $10,000, no positions, default watchlist in PLAN order, one snapshot; history <= 500 time-spaced points oldest first incl. first and latest; snapshots every 60 s and after each trade; skipped (null total) when a held ticker is unpriced; cleanup thins by tier and is idempotent | ✓ VERIFIED | Reset probe: 200 `{cash 10000.0, positions []}`, watchlist `AAPL,GOOGL,MSFT,AMZN,TSLA,NVDA,META,JPM,V,NFLX`, history exactly 1 point. 3 trades -> 3 snapshots. `test_history_is_capped_at_500_points_spaced_by_time`, `test_snapshots_are_recorded_every_interval`, `test_an_unpriced_holding_skips_the_snapshot_until_it_is_priced`, `test_a_second_cleanup_deletes_nothing`, `test_cleanup_deletes_exactly_what_keep_ids_drops`, `test_cleanup_runs_at_startup` pass; `snapshots.py` tiers (1 d / 7 d / 30 d, 600/3600/86400 s UTC slots) read and match PLAN §7 |
| 4 | Two overlapping trades never both pass the same cash/share check; SSE keeps ticking ~500 ms while trades/resets/snapshots run and serializes each tick once however many clients | ✓ VERIFIED | `_trade_unit` runs under `transaction()` = `BEGIN IMMEDIATE` plus one `asyncio.Lock`. `test_begin_immediate_alone_serializes_overlapping_buys` (20 threads, no asyncio lock: exactly 5 of 20 succeed, cash 50.0), `test_overlapping_portfolio_buys_never_overdraw_cash`, `test_slow_database_work_does_not_stall_the_loop_or_the_stream` (1 s DB unit, max loop gap < 0.2 s, stream delivers) pass. Live SSE: 6 events in 2.39 s (~0.5 s tick) with a reset just before. `stream.current_event` memoizes per cache version; `test_many_streams_share_one_serialization_per_version` passes |
| 5 | Server runs on runtime deps only (no `rich`), with or without a frontend build; export served at `/` with `/api/*` taking precedence; DB path configurable and tests never touch `db/finally.db`; invalid Massive key logged as auth/config error | ✓ VERIFIED | `test_server_modules_import_without_rich` (fresh interpreter, `sys.modules['rich']=None`) passes; `rich` only in the dev group of `pyproject.toml`. Probe with a built dir: `GET /` -> 200 HTML, `/api/zzz` -> JSON 404; without a build: starts, logs "serving the API only". `FINALLY_DB_PATH` honored; autouse isolation fixture; `/Users/.../finally/db/` holds only `.gitkeep`. `massive_source.py:218-219` logs ERROR naming `MASSIVE_API_KEY` on 401; 403/429/other have distinct messages (caplog tests pass) |

**Score:** 4/5 roadmap truths verified (0 present, behavior-unverified). All plan-level truths (01-01 through 01-07 frontmatter) were also checked; the only failing one is the same root cause as SC1 (plan 01-05 truth 2).

### Plan-level truths spot-checked beyond the roadmap

| Truth (plan) | Status | Evidence |
|--------------|--------|----------|
| Trade, cash/share check, snapshot in one BEGIN IMMEDIATE transaction on a worker thread (01-01, 01-07) | ✓ VERIFIED | `portfolio.py:128-138` `_trade_unit` = `apply_trade` + `_record_snapshot` in one `transaction()`; `test_a_rejected_trade_records_no_snapshot` |
| Cross-origin / `null` Origin rejected 403 on trade, watchlist POST/DELETE, reset (D-01) | ✓ VERIFIED | Probe: `Origin: http://evil.example` -> 403; `Origin: null` on reset -> 403; header-less requests pass. Same-site-by-Host check as specified (see WR-02) |
| Unpriced holding: price fields and totals are null, never 0 (01-06 prohibition) | ✓ VERIFIED | `valuation.py:71-72, 104-105`; snapshot skipped when total is None |
| Reset holds the Portfolio lock; trade racing reset lands wholly before or after | ✓ VERIFIED | `portfolio.py:209-212`; `test_a_trade_racing_a_reset_lands_entirely_before_or_after_it` passes |
| Shutdown cancels and awaits both background tasks before stopping the source | ✓ VERIFIED | `main.py:88-91`; `test_shutdown_stops_background_tasks_before_the_source` |
| Backstop truth: `get_portfolio` / history read cash+positions / all rows in one read transaction | ✓ VERIFIED | Direct probe: a reader in `read_transaction()` read cash 9900.0, a writer committed a 2-share buy, the reader then read qty 1.0 (pre-trade snapshot, consistent) |
| Backstop truth: cancelling the Massive source mid-poll ends cleanly via `stop()` | ✓ VERIFIED | Direct probe: `MockTransport` handler hung 30 s; `stop()` returned within 3 s, `is_running` False, `_mode`/`_backoff` unchanged, second `stop()` safe |
| Backstop truth: frontend-presence checked once in `create_app()`; `/api/*` JSON with or without build | ✓ VERIFIED | `main.py:107-113`; both configurations probed |
| Backstop truth: watchlist listing reads tickers once then the cache on the loop | ✓ VERIFIED | `portfolio.py:243-250` (one `to_thread`, then synchronous `_entry`) |

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `backend/app/services/portfolio.py` (300 lines) | Single write path, lock, to_thread units, post-commit sync, reset, history, cleanup | ✓ VERIFIED | All methods present and exercised by probes and tests |
| `backend/app/services/trading.py` | Decimal trade rules | ⚠️ DEFECT | Correct for in-range input; overflows at product >= ~1e26 (CR-01) |
| `backend/app/services/valuation.py` | Null-propagating valuation | ✓ VERIFIED | |
| `backend/app/services/snapshots.py` | `keep_ids`, `downsample_by_time` | ✓ VERIFIED | |
| `backend/app/tasks/periodic.py` | `run_periodic` | ✓ VERIFIED | Logs and continues on exception; CancelledError propagates |
| `backend/app/api/{portfolio,watchlist,system,errors,deps,schemas}.py` | Routes, error format, guard, models | ✓ VERIFIED | `schemas.py` lacks the quantity upper bound (CR-01) |
| `backend/app/database/__init__.py` | `transaction()`, `read_transaction()`, path config, PLAN-order seed | ✓ VERIFIED | |
| `backend/app/main.py` | `create_app`, lifespan-owned tasks, static serving | ✓ VERIFIED | |
| `backend/app/market/{stream,massive_source}.py`, `demo.py`, `pyproject.toml` | FIX-02/03/04 | ✓ VERIFIED | |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `api/portfolio.py` | `Portfolio.trade` | `execute_trade` awaits `portfolio.trade(...)` | WIRED |
| `Portfolio` | `transaction()` / `apply_trade` | `_trade_unit` | WIRED |
| `Portfolio` | `sync_priced_tickers` | `_sync_priced_tickers` after every commit (trade, add, remove, reset) | WIRED |
| `main.lifespan` | `Portfolio` + `run_periodic` | `record_snapshot` every 60 s, `cleanup_snapshots` at start then hourly | WIRED |
| `main.create_app` | error handlers, routers, catch-all, `app.frontend` | registration order verified (API first, catch-all last) | WIRED |
| `api/*` mutating routes | `require_same_origin` | `dependencies=[Depends(...)]` on trade, reset, watchlist POST and DELETE | WIRED |
| `Portfolio.cleanup/get_history` | `keep_ids` / `downsample_by_time` | direct calls | WIRED |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|----------|------|--------|-----------|--------|
| `GET /api/portfolio` | positions, cash, prices | SQLite read transaction + `PriceCache` | Yes (probed: values change with trades) | ✓ FLOWING |
| `GET /api/watchlist` | prices | `PriceCache` entries from the simulator | Yes (live 189.94 etc.) | ✓ FLOWING |
| `GET /api/portfolio/history` | snapshots | `portfolio_snapshots` rows written by trade/reset/recorder | Yes (3 trades -> 3 rows) | ✓ FLOWING |
| `/api/stream/prices` | full price state | `PriceCache.snapshot()` per version | Yes (10 tickers, ~0.5 s ticks) | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full suite | `uv run --locked pytest -q` | 294 passed | ✓ PASS |
| Lint / format | `ruff check .`, `ruff format --check .` | clean, 59 files formatted | ✓ PASS |
| End-to-end trade/watchlist/reset/history over HTTP | scratch `TestClient` probe against the real app | all as in the Truths table | ✓ PASS |
| Oversized quantity | same probe, `quantity` 1e9, 1e20, 1e23, 5e23, 1e24, 1e30 | 400 for <= 5e23, **500 for 1e24 and 1e30** (buy and sell) | ✗ FAIL |

### Probe Execution

Step 7c: SKIPPED. No `probe-*.sh` scripts exist or are declared by the plans.

### Requirements Coverage

All 26 IDs in the prompt appear in at least one plan's `requirements:` frontmatter, and `REQUIREMENTS.md` maps exactly these 26 to Phase 1. No orphaned requirements.

| Requirement | Source Plan(s) | Status | Evidence |
|-------------|----------------|--------|----------|
| FIX-01 | 01-01 | ✓ SATISFIED | Fresh-DB and reset watchlist in PLAN order (probe + `test_fresh_database_is_created_and_seeded`) |
| FIX-02 | 01-02 | ✓ SATISFIED | 401/403/429/other log classification, caplog tests, key never logged |
| FIX-03 | 01-02 | ✓ SATISFIED | `current_event` memoized per version; no per-client snapshot copy |
| FIX-04 | 01-02 | ✓ SATISFIED | `test_server_modules_import_without_rich`; rich is dev-only |
| FOUND-01 | 01-05 | ✓ SATISFIED | `{"detail": str}` for 422, 400, 404, 403, 500 and unknown `/api/*` |
| FOUND-02 | 01-01, 01-04, 01-07 | ✓ SATISFIED | `BEGIN IMMEDIATE` plus thread-level concurrency test |
| FOUND-03 | 01-01, 01-04 | ✓ SATISFIED | `to_thread` everywhere; loop-gap test |
| FOUND-04 | 01-01 | ✓ SATISFIED | `FINALLY_DB_PATH`, Docker default, isolation fixture, `db/` untouched |
| FOUND-05 | 01-05 | ✓ SATISFIED | Probed with and without a build |
| FOUND-06 | 01-01, 01-06, 01-07 | ✓ SATISFIED | All writes through `Portfolio`; priced set re-synced after each commit. (IN-01: a sync failure after commit would 500 a committed write; unlikely, see Info) |
| PORT-01 | 01-06 | ✓ SATISFIED | Shape and nulls verified |
| PORT-02 | 01-01, 01-04, 01-05 | ✓ SATISFIED | Trade response shape matches PLAN §8 |
| PORT-03 | 01-01, 01-04 | ✓ SATISFIED | Position deleted at zero |
| PORT-04 | 01-01, 01-04 | ✓ SATISFIED | Weighted average on buy, unchanged on sell; concurrent-avg test |
| PORT-05 | 01-01, 01-04 | ✓ SATISFIED | Fill = `round(price, 2)`, the SSE value |
| PORT-06 | 01-04, 01-05 | ✗ BLOCKED (partial) | 400/422 correct for all tested ranges **except** quantity >= 1e24, which returns 500 (CR-01) |
| PORT-07 | 01-07 | ✓ SATISFIED | Reset probed; race test passes |
| PORT-08 | 01-06 | ✓ SATISFIED | Held ticker stays priced; probed both ways |
| WATCH-01 | 01-06 | ✓ SATISFIED | |
| WATCH-02 | 01-06 | ✓ SATISFIED | Normalized, validated, duplicate no-op (IN-04: extra JSON keys accepted on this route) |
| WATCH-03 | 01-06 | ✓ SATISFIED | Simulator prices it immediately; Massive-null path covered by tests |
| WATCH-04 | 01-06 | ✓ SATISFIED | 204 then 404 |
| SNAP-01 | 01-03, 01-07 | ✓ SATISFIED | After every trade and every 60 s |
| SNAP-02 | 01-06, 01-07 | ✓ SATISFIED | Skip and null total on unpriced holding |
| SNAP-03 | 01-03, 01-07 | ✓ SATISFIED | |
| SNAP-04 | 01-03, 01-07 | ✓ SATISFIED | |

### Anti-Patterns Found

No `TBD`/`FIXME`/`XXX`/`TODO` or placeholder markers in `backend/app`. The only grep hit is the string `"HACK"` used as test data in `tests/market/test_contract.py:55`. No stubs, no hardcoded-empty data flowing to responses.

### Code-review findings weighed against the contract

| ID | Reproduced | Defeats a must-have or the §8 status-code contract? | Verdict |
|----|-----------|------------------------------------------------------|---------|
| CR-01 | Yes (1e24 and 1e30, buy and sell -> 500) | **Yes.** ROADMAP SC1, PORT-06 and plan 01-05's rejection truth promise 400/422 and PLAN §8 lists no 500 for trades. The request is an insufficient-cash/shares rejection in substance. No state is corrupted. | **GAP (blocker for sign-off)** |
| WR-01 | Yes (100 buys of 0.0001 AAPL @149.99: cash 9999.00, total value 10000.50, P&L 0.00; one sell -> cash 10000.50, +$0.50 from nothing) | No. Plan 01-04 explicitly specifies "quantity × fill rounded half-up to the cent" and `01-SECURITY.md` records sub-cent rounding as accepted risk AR-01 / T-01-13. It does contradict PLAN §7's remark that trades "don't change total value". | **WARNING, needs a human decision** |
| WR-02 | Yes (`Origin: http://evil.example:8000` + `Host: evil.example:8000` -> reset 200; plain foreign Origin -> 403) | No. D-01 is an approved deviation that is not in PLAN.md, and its stated rule is Origin == Host, which is what is built and tested. Classic CSRF is blocked; DNS rebinding is not. | **WARNING, needs a human decision** |
| IN-01 .. IN-08 | Not individually reproduced | No. None contradicts a must-have. IN-03 (no history point on a first launch until the first 60 s tick) is asserted by an existing test and PLAN only requires the starting point after reset. IN-01 and IN-02 are robustness edge cases. | Info |

All 11 review findings are still `open` in `01-REVIEW-DISPOSITION.md`; none has been fixed.

### Human Decisions Requested (non-blocking)

1. **WR-01 accounting drift.** Decide whether per-trade cent rounding is acceptable for a simulated-money portfolio piece (as AR-01 accepted for sub-cent trades) or whether cash should keep 6 decimals (the review's fix) so total value is invariant under a trade. The value created is at most about half a cent per trade, reachable only with tiny fractional quantities.
2. **WR-02 DNS rebinding.** Decide whether to add a `Host` allowlist (`localhost`, `127.0.0.1`, `[::1]`, plus `FINALLY_ALLOWED_ORIGINS` hosts). PLAN §11 publishes the app only on `127.0.0.1` (the Docker scripts arrive in Phase 4), but under rebinding the browser sends an attacker-chosen Host header anyway, so the bind address does not help. This mainly affects Firefox/Safari users who visit a hostile page; Chromium's Local Network Access mitigates it.

### Gaps Summary

One gap, one root cause: `TradeRequest.quantity` has no upper bound, and `apply_trade` computes `(quantity * fill).quantize(CENT)` in Python's default 28-digit Decimal context before it branches on side. Any product of about 1e26 or more raises `decimal.InvalidOperation`, which the generic handler turns into a 500. Requests up to 5e23 correctly get 400. Fix by (1) bounding the quantity at validation so it fails as 422, and (2) rejecting oversize quantities inside `Portfolio.trade`/`apply_trade` as `TradeRejected`, since the Phase 3 chat executor reuses this path and an LLM-proposed huge quantity must become a per-trade `failed` result rather than an exception. Add buy and sell cases at 1e24 to the trade-route tests. This is a gap-closure change of a few lines and does not affect any other must-have, so the rest of the phase can be treated as accepted once it lands.

No item is deferrable to a later phase: Phase 3's roadmap goal mentions reusing this path, not fixing it.

---

_Verified: 2026-12-15T16:10:00Z_
_Verifier: Claude (gsd-verifier)_
