---
phase: 01-backend-trading-api
reviewed: 2026-12-15T16:00:00Z
depth: standard
files_reviewed: 42
files_reviewed_list:
  - backend/app/api/__init__.py
  - backend/app/api/deps.py
  - backend/app/api/errors.py
  - backend/app/api/portfolio.py
  - backend/app/api/schemas.py
  - backend/app/api/system.py
  - backend/app/api/watchlist.py
  - backend/app/database/__init__.py
  - backend/app/errors.py
  - backend/app/main.py
  - backend/app/market/demo.py
  - backend/app/market/massive_source.py
  - backend/app/market/stream.py
  - backend/app/services/portfolio.py
  - backend/app/services/pricing.py
  - backend/app/services/snapshots.py
  - backend/app/services/trading.py
  - backend/app/services/valuation.py
  - backend/app/tasks/__init__.py
  - backend/app/tasks/periodic.py
  - backend/pyproject.toml
  - backend/tests/api/__init__.py
  - backend/tests/api/conftest.py
  - backend/tests/api/test_http_contract.py
  - backend/tests/api/test_portfolio_read.py
  - backend/tests/api/test_reset_history.py
  - backend/tests/api/test_trade_routes.py
  - backend/tests/api/test_watchlist.py
  - backend/tests/conftest.py
  - backend/tests/market/test_massive.py
  - backend/tests/market/test_stream.py
  - backend/tests/services/__init__.py
  - backend/tests/services/test_concurrency.py
  - backend/tests/services/test_snapshot_math.py
  - backend/tests/services/test_snapshot_service.py
  - backend/tests/services/test_trading.py
  - backend/tests/services/test_valuation.py
  - backend/tests/tasks/__init__.py
  - backend/tests/tasks/test_periodic.py
  - backend/tests/test_app.py
  - backend/tests/test_database.py
  - backend/tests/test_runtime_deps.py
findings:
  critical: 1
  warning: 2
  info: 8
  total: 11
  necessity: 1
status: issues_found
---

# Phase 1: Code Review Report

**Reviewed:** 2026-12-15T16:00:00Z
**Depth:** standard
**Files Reviewed:** 42
**Status:** issues_found

## Summary

I reviewed the Phase 1 backend: the HTTP layer (`app/api/`), the services (trading, valuation, snapshots, portfolio, pricing), the database helpers, the lifespan and periodic tasks, and the small changes to the market package. I checked each against PLAN.md §6-8. The full suite passes (294 tests, `uv run --locked pytest -q`).

Overall the structure is sound. One asyncio lock serializes writers, every unit of work uses `BEGIN IMMEDIATE`, valuation has a pure functional core, and the error-format override is consistent. I confirmed three defects with scratch probes (temporary files, since deleted):

- **CR-01:** a very large but well-formed `quantity` (≥ ~1e24) raises `decimal.InvalidOperation` inside the trade transaction. The API returns a generic **500** instead of a PLAN.md §8 400/422. Buys and sells are both affected.
- **WR-01:** rounding cash to the cent on every trade breaks the PLAN.md §7 rule that a trade leaves total value unchanged. 100 buys of 0.0001 AAPL at $149.99, then one sell, turned $10,000.00 into $10,000.50. Unrealized P&L read $0.00 the whole time.
- **WR-02:** a DNS-rebinding attack gets past the same-origin guard (decision D-01), because it compares `Origin` with the request's own `Host` header. `POST /api/portfolio/reset` with `Origin: http://evil.example:8000` and `Host: evil.example:8000` returned 200.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Very large trade quantities crash the trade path with HTTP 500

**File:** `backend/app/api/schemas.py:25-32`, `backend/app/services/trading.py:78`
**Issue:** `TradeRequest.quantity` has a lower bound (`gt=0`) and a 4-decimal check, but no upper bound. `apply_trade` then computes `(quantity * fill).quantize(CENT, ROUND_HALF_UP)` in the default Decimal context, which has 28 digits of precision. Any product that needs more than 28 digits at cent resolution raises `decimal.InvalidOperation`. That covers any quantity from about 1e23 up. The amount is computed before the buy/sell branch, so sells fail as well. No handler maps the error, so `_unexpected` returns `500 {"detail":"Internal server error"}`. Probe results with AAPL cached at 190.00:

```
Q 1e+24 buy 500 {"detail":"Internal server error"}
Q 1e+24 sell 500 {"detail":"Internal server error"}
Q 1e+300 buy 500 ...
```

PLAN.md §8 requires 422 for an invalid quantity, or 400 for insufficient cash or shares, and never 500. The schema docstring says the chat executor will reuse `TradeRequest` (Phase 3). An LLM-proposed trade with a huge quantity would then raise inside the chat execution loop rather than produce a per-trade `"failed"` result.

**Fix:** Bound the quantity at validation time, so the request fails as 422 before it reaches Decimal arithmetic. As a second layer, make the trade math unable to overflow:

```python
# schemas.py
MAX_QUANTITY = 1_000_000_000  # far above anything $10k can buy at >= $0.01

class TradeRequest(BaseModel):
    ...
    quantity: float = Field(gt=0, le=MAX_QUANTITY, allow_inf_nan=False, strict=True)
```

```python
# trading.py: also reject before arithmetic, for callers that bypass TradeRequest
if quantity > MAX_QUANTITY:
    raise TradeRejected("Insufficient cash" if side == "buy" else "Insufficient shares")
```

Add a `buy(quantity=1e24)` and a `sell` case to `test_malformed_trades_are_422`.

## Warnings

### WR-01: Rounding cash per trade breaks "trades don't change total value" and lets cash be created from nothing

**File:** `backend/app/services/trading.py:78-91` (with `backend/app/services/valuation.py:74-76`)
**Issue:** Each trade moves cash by `amount = (quantity * fill).quantize(CENT, ROUND_HALF_UP)`. The position, however, records the unrounded fill as `avg_cost`, and valuation prices the whole position at `quantity * price`. With quantities of up to 4 decimals and 2-decimal prices, the exact amount has up to 6 decimals. Every trade therefore drops or adds up to half a cent that the position does not account for, and splitting one order into many small ones compounds the error. I reproduced it with `apply_trade` directly:

```
100 x buy 0.0001 AAPL @ 149.99  -> cash 9999.00 (each 0.014999 rounds to 0.01)
                                  total_value 10000.50, unrealized_pnl 0.00
sell 0.01 AAPL @ 149.99          -> cash 10000.50, positions []
```

That is $0.50 created from nothing. Cost basis and cash disagree: the position says $1.50 was paid and the cash says $1.00. This contradicts PLAN.md §7 ("trades fill at the current price with no fees, so they don't change total value"). The post-trade snapshot also records a jump in value that has no market cause. The amounts are small, but the accounting identity is broken, and the same error accumulates in ordinary use with fractional quantities.

**Fix:** Do not round money that moves. `quantity` (≤ 4 dp) times `fill` (2 dp) is exact at 6 dp. Store it exactly and round only for display:

```python
EXACT = Decimal("0.000001")
amount = (quantity * fill).quantize(EXACT)  # exact: 4 dp x 2 dp
```

This keeps cash at 6 dp. `float` round-trips that precision for any reachable balance, and `PortfolioView.cash_balance` already rounds to cents for output. If cents-only cash is a hard requirement, round against the user instead: `ROUND_UP` (ceiling) for buys and `ROUND_DOWN` for sells. That stops value creation but still changes total value on a trade. Add a test asserting that `total_value` before and after a trade at an unchanged price is equal.

### WR-02: The same-origin guard can be bypassed by DNS rebinding

**File:** `backend/app/api/deps.py:57-61`
**Issue:** `require_same_origin` accepts any request whose `Origin` netloc equals the request's own `Host` header. Under DNS rebinding, an attacker page at `http://evil.example:8000` re-resolves `evil.example` to `127.0.0.1`. The browser then sends `Origin: http://evil.example:8000` and `Host: evil.example:8000` to the local app. The two match, so the guard passes, and the page can trade, reset and later spend OpenAI credit via chat. Because it is now same-origin, it can also read every GET response. The probe confirmed it: `POST /api/portfolio/reset` with that Origin/Host pair returned **200**. Decision D-01 says the guard exists to stop "any web page open in the user's browser" from trading or resetting, and this is the standard bypass for that threat model on localhost services. Chromium's Local Network Access protections reduce the risk on that browser, but Firefox and Safari do not.

**Fix:** Validate `Host` against an allowlist of loopback names, not against itself. Applying it app-wide also protects the GET routes and SSE:

```python
from starlette.middleware.trustedhost import TrustedHostMiddleware

app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "[::1]", *extra_hosts_from_env],
)
```

In `require_same_origin`, keep the Origin check, but compare against the allowlisted host set rather than the raw `Host` header. Add a test where Origin and Host both name a foreign domain and the request gets a 4xx.

## Info

### IN-01: A failure after commit returns 500 for a write that succeeded

**File:** `backend/app/services/portfolio.py:188-189`, `259-260`, `267-269`, `210-211`
**Issue:** `trade`, `add_to_watchlist`, `remove_from_watchlist` and `reset` commit their transaction and then call `_sync_priced_tickers()`. If that sync raises (a SQLite read error inside `priced_tickers`, or a source error), the route returns 500 even though the trade or change is already committed. A client or the Phase 3 chat loop that treats the 500 as a failure and retries would execute the trade twice. This is unlikely in this stack, but the failure is silent and duplicates money movement.
**Fix:** Wrap the post-commit sync in `try/except Exception: log.exception(...)` and return the committed result. The next mutation or restart re-syncs the priced set.

### IN-02: `transaction()` can hide the original error behind a failed ROLLBACK

**File:** `backend/app/database/__init__.py:71-76`
**Issue:** Some SQLite errors (SQLITE_FULL, IOERR, NOMEM, some BUSY cases) roll the transaction back automatically. The explicit `conn.execute("ROLLBACK")` then raises `cannot rollback - no transaction is active`, which replaces the real error. The real error survives only as `__context__`.
**Fix:** `if conn.in_transaction: conn.execute("ROLLBACK")`. Alternatively, wrap the ROLLBACK in `contextlib.suppress(sqlite3.Error)` and re-raise the original.

### IN-03: A fresh database has no history point until the first 60-second tick

**File:** `backend/app/main.py:76`, `backend/app/database/__init__.py:107-108`
**Issue:** `init_db` seeds cash and the watchlist but records no snapshot, and the recorder starts with `run_immediately=False`. On first launch, `GET /api/portfolio/history` returns `[]` for up to a minute. Reset records a starting snapshot "so the P&L chart has a starting point" (PLAN.md §8), but first launch does not.
**Fix:** Record one snapshot when seeding a fresh database, as `_reset_unit` does, or start the recorder with `run_immediately=True`.

### IN-04: `WatchlistAddRequest` accepts unknown fields; `TradeRequest` rejects them

**File:** `backend/app/api/schemas.py:40-43`
**Issue:** `POST /api/watchlist` with `{"ticker":"pypl","foo":1}` returns 200, while an extra key on a trade returns 422 (`test_malformed_trades_are_422[extra-key]`). The malformed-input rules are inconsistent.
**Fix:** Add `model_config = ConfigDict(extra="forbid")` to `WatchlistAddRequest`.

### IN-05: The `InvalidTickerError` handler is called "defensive" but is load-bearing

**File:** `backend/app/api/errors.py:58`, `backend/app/api/watchlist.py:46-47`
**Issue:** The comment `# raised outside Pydantic; defensive` suggests the handler could be dropped. `DELETE /api/watchlist/{ticker}` validates with `normalize_ticker` outside Pydantic, though, so this handler is the only thing that turns a bad path ticker into 422 instead of 500.
**Fix:** Reword the comment to say the DELETE route relies on it. Alternatively, validate the path parameter with `Annotated[str, AfterValidator(normalize_ticker)]` so that Pydantic owns it.

### IN-06: Unhandled exceptions are logged twice

**File:** `backend/app/api/errors.py:70-73`
**Issue:** A handler registered for `Exception` runs inside Starlette's `ServerErrorMiddleware`, which re-raises after sending the response so the server can log it. `log.exception("Unhandled error")` plus uvicorn's own "Exception in ASGI application" produce two tracebacks per failure.
**Fix:** Drop the `log.exception` call and rely on the server log, or keep it and accept the duplicate deliberately.

### IN-07: Impossible-state guard: zero average cost in valuation

**File:** `backend/app/services/valuation.py:77`
**Category:** necessity
**Issue:** `... / avg_cost * 100) if avg_cost else None` guards against `avg_cost == 0`. Only `apply_trade` writes positions (`trading.py:97-103`), and it stores a weighted mean of fills. `Portfolio.trade` rejects any fill `<= 0` (`portfolio.py:185`), so a stored average cost of zero should not be reachable from app code. Calling this impossible rests on future callers of `apply_trade` going through `Portfolio.trade`, so it is Info.
**Fix:** Optional: keep the guard and note the invariant in a comment, or assert `avg_cost > 0` in `apply_trade`, where the invariant is established.

### IN-08: Timing-margin tests that may flake on a loaded CI runner

**File:** `backend/tests/tasks/test_periodic.py:46-54`, `backend/tests/test_app.py:148-153`
**Issue:** `test_waits_one_interval_first_unless_run_immediately` asserts zero calls after `sleep(0.02)` against a 0.05 s interval, a 30 ms margin. `test_snapshots_are_recorded_every_interval` expects at least two worker-thread DB snapshots within 0.3 s. Both depend on scheduler latency.
**Fix:** Widen the margins (for example a 0.5 s interval with an assert at 0.1 s), or poll with a deadline as `wait_for_calls` already does.

---

_Reviewed: 2026-12-15T16:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
