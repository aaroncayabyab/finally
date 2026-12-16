---
phase: 02-trading-workstation-ui
reviewed: 2026-12-15T22:19:16Z
depth: standard
files_reviewed: 23
files_reviewed_list:
  - backend/app/services/valuation.py
  - backend/tests/api/test_portfolio_read.py
  - backend/tests/services/test_valuation.py
  - frontend/components/FlashPrice.tsx
  - frontend/components/livePrice.test.tsx
  - frontend/features/Workstation.test.tsx
  - frontend/features/chart/MainChart.test.tsx
  - frontend/features/chart/MainChart.tsx
  - frontend/features/header/Header.test.tsx
  - frontend/features/header/Header.tsx
  - frontend/features/pnl/PnlChart.test.tsx
  - frontend/features/pnl/PnlChart.tsx
  - frontend/features/watchlist/WatchlistPanel.test.tsx
  - frontend/features/watchlist/WatchlistPanel.tsx
  - frontend/features/watchlist/WatchlistRow.tsx
  - frontend/lib/account/actions.test.ts
  - frontend/lib/account/actions.ts
  - frontend/lib/market/marketStore.test.ts
  - frontend/lib/market/marketStore.ts
  - frontend/lib/portfolio/derive.test.ts
  - frontend/lib/portfolio/derive.ts
  - frontend/lib/portfolio/pnlSeries.test.ts
  - frontend/lib/portfolio/pnlSeries.ts
findings:
  critical: 0
  warning: 2
  info: 4
  total: 6
  necessity: 1
status: issues_found
---

# Phase 2: Code Review Report (incremental re-review, gap plans 02-11..02-14)

**Reviewed:** 2026-12-15T22:19:16Z
**Depth:** standard
**Files Reviewed:** 23
**Status:** issues_found

## Summary

This is an incremental re-review of the changes since `d1cac11`, which are the fixes for the previous review's CR-01 and WR-01 to WR-05. I read every changed file in full, plus the code they rely on: `snapshots.py` (cleanup tiers and downsampling), `massive_source.py` (timestamps), `trading.py` (weighted average), `priceStream.ts`, `selectionStore.ts`, `Workstation.tsx` (`SelectionSync`), `useLivePortfolio.ts`, `useThrottledValue.ts` and `AddTickerForm.tsx`. The targeted checks all pass: backend pytest on valuation and portfolio-read (19 passed), `ruff check`, 12 Vitest files with 182 tests, `tsc --noEmit`, and `eslint`.

How the previous findings stand:

- **CR-01 (P&L chart blank on thinned or downsampled history): resolved.** `breakThreshold` uses the largest of the cleanup slot, the downsample step and the raw cadence, multiplied by 3. I ran a throwaway script in `$TMPDIR` against the real `pnlSeries.ts`. It used continuous histories of 1.3, 1.6, 2.5 and 10 days with backend-style thinning and nearest-by-time downsampling. None of them produced breaks or isolated points, whether `liveAt` was the server clock, 15 minutes stale, 60 hours stale or null. Stranded points are now drawn as dots (`isolatedPoints`). One narrow clock-source gap remains (IN-01).
- **WR-01 (removing the selected row): resolved for a single removal.** The hand-off now happens inside `removeTicker`, before the refetch that triggers reconciliation. Two removals in quick succession can still move the selection to a row that was already removed (WR-01 below).
- **WR-02 (flash on ticker switch): resolved.** `key={selected}` remounts `FlashPrice`. `price` is not throttled (only the series is), so the remounted cell never sees the previous ticker's value.
- **WR-03 (skeletons forever with nothing priced): resolved.** The new `received` flag is set by any delivered event. The P&L chart's live tail is still keyed on `lastTickAt` (IN-02).
- **WR-04 (browser and server P&L disagree): the two now match, but the server's P&L no longer matches the money actually spent.** See WR-02 below.
- **WR-05 (nested interactive controls): resolved.** The row is now a plain container. A real `<button>` holding the ticker is the keyboard and assistive-tech selection control, and the remove button is its sibling.

Still open: the earlier Info items IN-01 (heatmap tiles are mouse-only), IN-02 (`apiFetch` drops `Headers` instances), IN-03 (reset failure copy) and IN-04 (`useThrottledValue` `ms <= 0` branch). Their files were not changed in this range and were not re-reviewed, so they are not counted here.

## Warnings

### WR-01: Two quick removals can move the selection to a ticker that was already removed

**File:** `frontend/lib/account/actions.ts:52-65`
**Issue:** `removeTicker` computes `next` when it is called, from the selection at that moment: `selectionAfterRemoval(order, ticker, selectionStore.getState().selected, positions)`. It applies `next` later, after the DELETE resolves, but only if the selection is then `ticker`. If the selection was something else at call time, `selectionAfterRemoval` returns that other ticker unchanged as `next`. A later hand-off from a different in-flight removal can then make the guard true, and the stale `next` gets applied.

Sequence with watchlist `[AAPL, NVDA, MSFT]` and NVDA selected:
1. Remove NVDA: `next = MSFT`, DELETE in flight.
2. Remove MSFT while that is pending. The selection is still NVDA, so `next = NVDA` (the "unchanged" branch).
3. The NVDA DELETE resolves. The selection is NVDA, so it moves to MSFT, and the NVDA refetch starts.
4. The MSFT DELETE resolves (it was sent before the refetch). The selection is now MSFT, so `moveSelection("NVDA")` runs, selecting a ticker the user just removed.

The main chart briefly switches to NVDA. If NVDA is not held, the next reconcile corrects it to AAPL. If NVDA is held, `reconcileSelection` keeps it, because it is still a position. The selection then stays on NVDA instead of AAPL, the row that should take MSFT's place. The per-row "removing" state in `WatchlistPanel.tsx:77-89` does not prevent two different rows being removed at once.
**Fix:** `next` is applied only when the selection is `ticker`, so compute it as if `ticker` were selected. Optionally, skip rows whose removal is still in flight:
```ts
const next = selectionAfterRemoval(order, ticker, ticker, positions);
```
Add a test to `actions.test.ts` with two overlapping removals whose DELETEs resolve in order.

### WR-02: Server unrealized P&L is now computed from the rounded average, so it disagrees with total value and cash

**File:** `backend/app/services/valuation.py:67-84` (mirrored in `frontend/lib/portfolio/derive.ts:4-6,107-117`)
**Issue:** The WR-04 fix values each position from `avg_cost` quantized to 4 dp, while `trading.py:97` keeps the full-precision weighted average. Both sides now agree, but the reported P&L no longer matches the cash actually spent. The repo's own test shows this. In `test_portfolio_read.py:64-88`, 100 @ $10.00 plus 200 @ $10.01 with no sells gives `total_value` 9998.00, which is exactly $2.00 below the starting $10,000. Yet `unrealized_pnl` is −2.01.

With no realized trades, PLAN.md §8 ("realized P&L … its effect is visible in cash and total value") implies `total_value − initial cash == unrealized_pnl`. The header now shows Portfolio value $9,998.00 next to Unrealized P&L −$2.01, and the P&L chart's change since its first point shows −$2.00. The error grows with position size, up to qty × $0.00005 per position (for example $0.50 on 10,000 shares). It will also reach the Phase 3 LLM's portfolio context.

Rounding the average anywhere has this problem, whether in valuation (the current approach) or in storage (the other option from the earlier review): qty × avg4 ≠ Σ qty_i × fill_i.
**Fix:** Keep the full-precision cost basis on the server and send it, so the browser does not rebuild it from the rounded average:
```py
cost = _money(_dec(row.quantity) * _dec(row.avg_cost))  # full-precision basis, cents
pnl = market_value - cost
entry["cost_basis"] = float(cost)
percent = _money((market_value - cost) / cost * 100) if cost else None
```
Then use `position.cost_basis` in `derivePortfolio` in place of `productCents(qty4, avg4)`, and compute the percent from cents. This adds a field to the PLAN.md §8 position shape, so record that in the contract. If adding a field is not acceptable, document the cent drift and drop the "same cents" claim. In either case, fix the test so `unrealized_pnl == total_value − 10000` when nothing has been sold.

## Info

### IN-01: The P&L age clock is the SSE price timestamp, which under Massive is market time, not the server clock

**File:** `frontend/lib/portfolio/pnlSeries.ts:67-68,93`
**Issue:** The docstring says `now` is "the live time from the SSE stream … (the server clock that thinned the data)". Under the simulator that is true. Under Massive, though, the timestamps are the last-trade time (15 minutes delayed or older) or the end-of-day close (`massive_source.py:35-43,316`), which can be days behind the clock that recorded and thinned the snapshots. Ages are then underestimated, and so are the cleanup slots. In practice the downsample `step` term covers this; my simulations found no false breaks. The exception is a history of 500 rows or fewer spanning roughly 1 to 1.7 days (for example, a two-hour session yesterday plus a few minutes today). There, 10-minute-tier pairs can fall back to the 5-minute floor and be drawn as dots instead of a line.
**Fix:** `const now = Math.max(liveAt ?? -Infinity, newest ?? -Infinity);` (newest snapshot time is server clock), and correct the docstring. Better still, return the server's `now` in the history response.

### IN-02: The P&L chart still has no live tail when nothing is priced

**File:** `frontend/features/pnl/PnlChart.tsx:92-96,110`
**Issue:** WR-03 moved the Header and `FlashPrice` to `received`. The P&L tail is still `{ total, at: lastTickAt }`, and `lastTickAt` stays null when every event is `{"prices": []}`. With an empty watchlist and no positions, the header goes live at $10,000, but the P&L chart has no live dot and no right-hand point. If history is still empty, it shows an empty plot. The values still agree, because the stored snapshots are cash-only too, so this is cosmetic.
**Fix:** When `received` is true and `lastTickAt` is null, fall back to the newest snapshot time (or the server time) for the tail's `at`.

### IN-03: Impossible-state guard — `state.received` clause in `applyEvent`'s early return

**File:** `frontend/lib/market/marketStore.ts:123`
**Category:** necessity
**Issue:** The clause exists so that a first event that changes nothing and is not a baseline still sets `received`. The only production caller is `priceStream.ts:54`, and it passes `baseline = awaitingBaseline`, which `onopen` sets to true (`priceStream.ts:34-38`) before any message can be handled. EventSource always dispatches `open` before `message`, so the first event that reaches `applyEvent` in production is always a baseline, and baselines already write. Only `marketStore.test.ts` ("is set by an empty non-baseline first event") reaches this branch. This rests on EventSource ordering, not on anything provable from the repo, so it is Info.
**Fix:** Keep it as cheap defense if direct callers are expected (for example, Phase 3 test helpers). Otherwise drop the clause and its test, and note the baseline invariant in the docstring.

### IN-04: The watchlist select button uses toggle semantics (`aria-pressed`) for a single-select choice

**File:** `frontend/features/watchlist/WatchlistRow.tsx:104-117`
**Issue:** `aria-pressed` tells screen readers the button is a toggle. Pressing the selected row's button does not un-press it (`selectTicker` is idempotent), and selecting another row un-presses this one. That is radio or current-item behavior, so the announced state is misleading. This was carried over from the old `role="button"` row.
**Fix:** Use `aria-current={selected ? "true" : undefined}` on the button, or model the list as `role="listbox"` with `role="option"` and `aria-selected`, if the row structure is reworked.

---

_Reviewed: 2026-12-15T22:19:16Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
