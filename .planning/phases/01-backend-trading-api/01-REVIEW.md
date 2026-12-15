---
phase: 01-backend-trading-api
reviewed: 2026-12-15T18:00:00Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - backend/app/api/schemas.py
  - backend/app/services/portfolio.py
  - backend/app/services/trading.py
  - backend/tests/api/test_trade_routes.py
  - backend/tests/services/test_trading.py
findings:
  critical: 0
  warning: 1
  info: 2
  total: 3
  necessity: 0
status: issues_found
---

# Phase 1: Code Review Report (incremental, gap-closure plan 01-08)

**Reviewed:** 2026-12-15T18:00:00Z
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

This is an incremental review of the five files that changed since `fc98fb6`, in gap-closure plan 01-08. That plan fixes the earlier review's CR-01: a trade quantity of about 1e24 or more made `apply_trade` raise `decimal.InvalidOperation`, so `POST /api/portfolio/trade` returned 500. I read every file in full and the diff, ran the whole suite (`.venv/bin/python -m pytest`: 315 passed), and checked the edge cases with short scratch probes in a temporary database (nothing was written to the repo).

**CR-01 is resolved.**
- `TradeRequest.quantity` now has `le=MAX_QUANTITY`. Probes confirm that `1e24`, the integer `10**24` and `1000000000.0001` all fail with `less_than_equal`, so they return 422 before any Decimal arithmetic. `1000000000` and `999999999.9999` pass validation.
- `apply_trade` checks the cap first (`trading.py:77-78`), before it reads the account or multiplies. A `Portfolio.trade` caller that skips `TradeRequest` now gets `TradeRejected` for an oversize quantity, not a Decimal error. A test confirms the lock and transaction are released afterwards.
- The new tests cover both layers, both sides and the values on each side of the cap.

The remaining problems are about how far the new docstrings overstate the protection:
- **WR-01:** the `Portfolio.trade` docstring now says the Phase 3 chat executor may skip `TradeRequest`. But `apply_trade` only guards the upper bound. A zero, negative or NaN quantity from such a caller still crashes, or creates cash out of nothing.
- **IN-01:** the "inside the Decimal context" argument assumes a bound on the fill price that nothing enforces.
- **IN-02:** the oversize rejection reuses "Insufficient cash"/"Insufficient shares", and one test pins that wording in a setup where it is false.

The `apply_trade` guard repeats the Pydantic bound on purpose, as defense in depth for callers that are not HTTP routes, so it is not a necessity finding.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: `Portfolio.trade` docstring tells the chat executor to skip `TradeRequest`, but `apply_trade` checks only the upper bound

**File:** `backend/app/services/portfolio.py:177-183` (with `backend/app/services/trading.py:77-78`, `backend/app/api/schemas.py:2`)
**Issue:** The new docstring says: "apply_trade enforces MAX_QUANTITY again as TradeRejected, so a caller that skips TradeRequest (the Phase 3 chat executor) gets a per-trade rejection rather than a Decimal error." This names the chat executor as a caller that skips `TradeRequest`, and it implies that skipping is safe. Two other sources say the opposite:
- `schemas.py:2` says these request models are "shared by the HTTP routes and the chat executor".
- Threat T-01-27 in 01-08-PLAN.md says "Phase 3 must validate each LLM trade with TradeRequest.model_validate".

The safety claim is also false for every input except an oversize one. `apply_trade` checks only `quantity > MAX_QUANTITY`. I probed it on a fresh account at a $190.00 fill:
- `Decimal("0")` buy on an unheld ticker: `decimal.InvalidOperation` (DivisionUndefined, from `new_avg = (...) / new_qty` with `new_qty == 0`, `trading.py:97`). This is the same failure CR-01 fixed.
- `Decimal("-100")` buy: **succeeds and raises cash to $29,000.00**. `amount` is negative, so `cash -= amount` adds money, and the negative `new_qty` falls under `DUST`, which deletes the position.
- `Decimal("NaN")`: `decimal.InvalidOperation` from the new guard itself, because ordering comparisons on a Decimal NaN raise under the default context.

If a Phase 3 implementer follows this docstring and passes LLM quantities straight to `Portfolio.trade`, a negative quantity from the model creates cash out of nothing. A zero quantity aborts the remaining actions with an unhandled exception.

**Fix:** Pick one contract and enforce it. Either correct the docstring so it requires `TradeRequest`:
```python
        Callers must pass input validated by TradeRequest (the HTTP route and the Phase 3
        chat executor both do): a normalized ticker, a side of "buy" or "sell" and a
        positive quantity of at most MAX_QUANTITY with at most 4 decimal places. apply_trade
        re-checks only the upper bound, as defense in depth against Decimal overflow.
```
or make the guard in `apply_trade` reject everything `TradeRequest` rejects, so the docstring's claim holds:
```python
    if not quantity.is_finite() or quantity <= 0 or quantity != quantity.quantize(Q4):
        raise TradeRejected("Invalid quantity")
    if quantity > MAX_QUANTITY:
        raise TradeRejected("Insufficient cash" if side == "buy" else "Insufficient shares")
```
Check `is_finite()` first so the NaN comparison never runs. Add service tests for 0, -1, NaN and 5-decimal quantities.

## Info

### IN-01: The cap keeps the arithmetic inside the Decimal context only if the fill price is bounded, and nothing bounds it

**File:** `backend/app/services/trading.py:23-27`, `trading.py:91`
**Issue:** The comment says the cap "keeps quantity × fill inside Decimal's default 28-digit context: 1e9 × $1,000,000.00 needs 18 digits". That holds only while `fill` stays below about $1e16. `Portfolio.trade` (`portfolio.py:187-189`) requires `fill` to be finite and positive, with no upper limit. A probe confirms that `Decimal(10**9) * Decimal(str(round(1e17, 2)))` followed by `.quantize(CENT)` raises `InvalidOperation`. Neither the simulator nor Massive can realistically produce such a price, so this is not reachable today. Still, the comment states a guarantee the code does not enforce.
**Fix:** Either reword the comment to state the assumption ("assumes fills below ~$1e16; real and simulated prices are far below that"), or reject an absurd fill in `Portfolio.trade` next to the existing `fill <= 0` check.

### IN-02: The oversize rejection reuses the insufficient-funds messages, and one test pins them in a state where they are false

**File:** `backend/app/services/trading.py:77-78`, `backend/tests/services/test_trading.py:210-215`
**Issue:**
- In every reachable account state the reused messages are true. Fills are at least $0.01, so more than 1e9 shares cost more than $10M, and holdings stay far below 1e9.
- `test_quantity_one_step_above_the_cap_is_rejected_even_with_cash` sets cash to $1e12 and buys 1000000000.0001 shares at $0.01, which costs about $10M. It asserts "Insufficient cash". This pins a message that is factually wrong in the test's own setup.
- PLAN.md §8 classes an invalid quantity as a malformed-input error, not an insufficient-funds rejection.

The 01-08 plan chose this wording on purpose, so this is a clarity point, not a defect.
**Fix:** Optionally use a specific message, such as `TradeRejected(f"Quantity exceeds the maximum of {MAX_QUANTITY:,}")`, and update the two service tests and the Portfolio test to match. Otherwise, add a comment to the test saying the message is a deliberate simplification.

---

_Reviewed: 2026-12-15T18:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
