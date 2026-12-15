---
phase: 02-trading-workstation-ui
reviewed: 2026-12-15T20:42:13Z
depth: standard
files_reviewed: 91
files_reviewed_list:
  - backend/app/api/errors.py
  - backend/app/api/headers.py
  - backend/app/main.py
  - backend/tests/api/test_http_contract.py
  - frontend/.gitignore
  - frontend/AGENTS.md
  - frontend/README.md
  - frontend/app/globals.css
  - frontend/app/layout.tsx
  - frontend/app/page.tsx
  - frontend/components/Button.tsx
  - frontend/components/ChangeChip.tsx
  - frontend/components/Dialog.tsx
  - frontend/components/FlashPrice.tsx
  - frontend/components/Input.tsx
  - frontend/components/Panel.tsx
  - frontend/components/Skeleton.tsx
  - frontend/components/Sparkline.test.tsx
  - frontend/components/Sparkline.tsx
  - frontend/components/StatusDot.tsx
  - frontend/components/Toaster.tsx
  - frontend/components/feedback.test.tsx
  - frontend/components/livePrice.test.tsx
  - frontend/components/primitives.test.tsx
  - frontend/eslint.config.mjs
  - frontend/features/Workstation.test.tsx
  - frontend/features/Workstation.tsx
  - frontend/features/chart/MainChart.test.tsx
  - frontend/features/chart/MainChart.tsx
  - frontend/features/conformance.test.tsx
  - frontend/features/header/Header.test.tsx
  - frontend/features/header/Header.tsx
  - frontend/features/heatmap/Heatmap.test.tsx
  - frontend/features/heatmap/Heatmap.tsx
  - frontend/features/perf.spike.test.tsx
  - frontend/features/pnl/PnlChart.test.tsx
  - frontend/features/pnl/PnlChart.tsx
  - frontend/features/positions/PositionsTable.test.tsx
  - frontend/features/positions/PositionsTable.tsx
  - frontend/features/reset/ResetDialog.test.tsx
  - frontend/features/reset/ResetDialog.tsx
  - frontend/features/resilience.test.tsx
  - frontend/features/trade/TradeBar.test.tsx
  - frontend/features/trade/TradeBar.tsx
  - frontend/features/watchlist/AddTickerForm.tsx
  - frontend/features/watchlist/WatchlistPanel.test.tsx
  - frontend/features/watchlist/WatchlistPanel.tsx
  - frontend/features/watchlist/WatchlistRow.tsx
  - frontend/hooks/useElementSize.ts
  - frontend/hooks/useLivePortfolio.test.tsx
  - frontend/hooks/useLivePortfolio.ts
  - frontend/hooks/useThrottledValue.test.tsx
  - frontend/hooks/useThrottledValue.ts
  - frontend/lib/account/accountStore.test.ts
  - frontend/lib/account/accountStore.ts
  - frontend/lib/account/actions.test.ts
  - frontend/lib/account/actions.ts
  - frontend/lib/api/client.ts
  - frontend/lib/api/endpoints.ts
  - frontend/lib/api/types.ts
  - frontend/lib/chartTiming.ts
  - frontend/lib/cn.ts
  - frontend/lib/format.test.ts
  - frontend/lib/format.ts
  - frontend/lib/market/marketStore.test.ts
  - frontend/lib/market/marketStore.ts
  - frontend/lib/market/priceStream.test.ts
  - frontend/lib/market/priceStream.ts
  - frontend/lib/market/series.test.ts
  - frontend/lib/market/series.ts
  - frontend/lib/market/sparkPath.test.ts
  - frontend/lib/market/sparkPath.ts
  - frontend/lib/portfolio/derive.test.ts
  - frontend/lib/portfolio/derive.ts
  - frontend/lib/portfolio/heatmap.test.ts
  - frontend/lib/portfolio/heatmap.ts
  - frontend/lib/portfolio/pnlSeries.test.ts
  - frontend/lib/portfolio/pnlSeries.ts
  - frontend/lib/ui/selectionStore.test.ts
  - frontend/lib/ui/selectionStore.ts
  - frontend/lib/ui/toastStore.ts
  - frontend/lib/validation.test.ts
  - frontend/lib/validation.ts
  - frontend/next.config.ts
  - frontend/package.json
  - frontend/testing/fakeEventSource.ts
  - frontend/testing/mockApi.ts
  - frontend/tsconfig.json
  - frontend/vitest.config.mts
  - frontend/vitest.setup.ts
findings:
  critical: 1
  warning: 5
  info: 4
  total: 10
  necessity: 1
status: issues_found
---

# Phase 2: Code Review Report

**Reviewed:** 2026-12-15T20:42:13Z
**Depth:** standard
**Files Reviewed:** 91
**Status:** issues_found

## Summary

I reviewed the Phase 2 frontend (stores, SSE client, valuation, charts, panels, primitives, test harness) and the backend security-header change, checking them against PLAN.md §6, §8 and §10. I also read the backend code they depend on (`valuation.py`, `trading.py`, `snapshots.py`, `stream.py`, `deps.py`, `tickers.py`). The existing suite passes (`vitest run`: 354 passed, 1 skipped), and so do `tsc --noEmit` and `eslint`. Even so, several defects only show up with real data or with the whole Workstation mounted:

- **CR-01:** the P&L chart's gap rule is fixed at 5 minutes. The backend thins snapshots older than a day to one every 10 minutes, and it spaces history points further apart once the history is long. Under either condition every pair of points gets a line break, so the chart goes blank in normal multi-day use.
- **WR-01 and WR-02:** I reproduced both with a throwaway Vitest test against the real `<Workstation />` (written in `$TMPDIR` and deleted afterwards; no repo files changed):
  - Removing the selected watchlist row moves the selection to the first row (AAPL), not to the row that took its place (MSFT). `SelectionSync` reconciles before `onRemove` gets a chance. The panel-only test passes because it does not mount `SelectionSync`.
  - Selecting a different ticker makes the main-chart price flash (`flash-up`). This happened when switching from AAPL $190 to NVDA $500.

The backend `SecurityHeadersMiddleware` is a correct pure-ASGI wrapper that does not buffer SSE. The 500 handler correctly sets the headers itself, because Starlette sends that response from outside the middleware. I found no injection or XSS: server text is always rendered as React text, and tickers are validated before they are interpolated into a selector.

## Critical Issues

### CR-01: P&L chart line disappears for any history older than a day (fixed 5-minute gap threshold vs thinned and downsampled snapshots)

**File:** `frontend/lib/portfolio/pnlSeries.ts:9,44-51` (rendered by `frontend/features/pnl/PnlChart.tsx:189-200`)
**Issue:** `buildPnlSeries` inserts a `null` between any two consecutive points more than `GAP_MS = 300_000` (5 min) apart. `PnlChart` draws the series with `connectNulls={false}` and `dot={false}`, so a point with a null on both sides draws nothing. Two backend behaviors from the contract routinely space points more than 5 minutes apart:
1. **Snapshot cleanup (PLAN.md §7):** snapshots aged 1 to 7 days are kept at one per 10 minutes, 7 to 30 days at one per hour, and older than that at one per day. Every adjacent pair in those tiers is 10 minutes or more apart, so the whole region becomes isolated points and is invisible.
2. **History downsampling (`backend/app/services/snapshots.py:83-109`):** with more than 500 rows, points are picked evenly by time at `span / 499`. Once the history spans about 41.6 hours (499 × 5 min), every interval is longer than 5 minutes, so every pair is split and only the live `ReferenceDot` remains.

The span counts wall-clock time since the first snapshot, not running time, so this is the normal case. A user who runs the app on Monday and again on Wednesday sees a blank P&L chart. `pnlSeries.test.ts` only exercises evenly spaced fresh data, so the suite stays green.
**Fix:** Make the break threshold follow the data's expected spacing, not a constant. For example, only break when a gap is much larger than both the downsample step and the cleanup slot for that age:
```ts
const DAY = 86_400_000;
function slotFor(ageMs: number): number {
  if (ageMs < DAY) return 60_000;          // raw 60 s snapshots
  if (ageMs < 7 * DAY) return 600_000;     // 10 min tier
  if (ageMs < 30 * DAY) return 3_600_000;  // hourly tier
  return DAY;                              // daily tier
}
// in buildPnlSeries, with now = liveAt ?? last point t, step = span / 499 when snapshots.length >= 500:
const expected = Math.max(slotFor(now - prev.t), step, 60_000);
if (p.t - prev.t > Math.max(GAP_MS, 3 * expected)) series.push({ t: midpoint, v: null });
```
Add tests with 10-minute and 1-hour spaced snapshots and with a 500-point history spanning 3 days. Each should produce no null breaks.

## Warnings

### WR-01: Removing the selected watchlist row selects the first row, not the row that took its place

**File:** `frontend/features/watchlist/WatchlistPanel.tsx:84-104`, `frontend/features/Workstation.tsx:32-51`
**Issue:** `onRemove` computes `next` (the row that took the removed row's place) and then awaits `removeTicker()`, which awaits `refreshWatchlist()`. Writing the refreshed watchlist into the store triggers a synchronous re-render, and `SelectionSync`'s effect then calls `reconcileSelection()`. The removed ticker is no longer watched, so it sets the selection to `watchlist[0]`. When control returns to `onRemove`, `selectionStore.getState().selected === ticker` is already false, so `moveSelection(next)` never runs.
Reproduced with the full `<Workstation />`, watchlist `[AAPL, NVDA, MSFT]`: select NVDA, remove it, and the selection becomes `AAPL`. It is AAPL both with and without `IS_REACT_ACT_ENVIRONMENT`. The UI-SPEC rule ("the row that took its place") holds only in `WatchlistPanel.test.tsx:410`, which renders the panel without `SelectionSync`.
**Fix:** Move the selection before the reconcile can see the removal. Either call `moveSelection(next)` before `refreshWatchlist()` runs (inside `removeTicker`, after the DELETE resolves), or drop the `selected === ticker` check and apply `next` whenever the selection is still `ticker` or already equals the reconcile fallback:
```ts
await deleteWatchlistOrTreat404(ticker);
if (selectionStore.getState().selected === ticker) moveSelection(next); // before the refetch
await refreshWatchlist();
```
Add a Workstation-level test for this hand-off.

### WR-02: Main chart price flashes green or red when the user selects a different ticker

**File:** `frontend/features/chart/MainChart.tsx:273-277`, `frontend/components/FlashPrice.tsx:41-55`
**Issue:** The main chart reuses one `FlashPrice` instance for whichever ticker is selected. When the selection changes, `price` jumps from the old ticker's price to the new one's. `FlashPrice` treats that as a tick: same epoch, connected, different text. It then applies `flash-up` or `flash-down` depending on whether the new ticker's price is higher than the old one's.
Reproduced: switching from AAPL ($190) to NVDA ($500) leaves `main-chart-price` with class `flash-up`. PLAN.md §10 says to flash only when *a ticker's* price differs from the last one received. A flash comparing two different tickers gives the user false direction information.
**Fix:** Remount the cell per ticker so a new selection counts as a first paint:
```tsx
<FlashPrice key={selected} price={price} testId="main-chart-price" ... />
```

### WR-03: Header stats stay as skeletons forever when nothing is priced (empty watchlist and no positions)

**File:** `frontend/lib/market/marketStore.ts:90-127`, `frontend/features/header/Header.tsx:69-77`, `frontend/components/FlashPrice.tsx:29`
**Issue:** `firstTickAt` is set to `state.firstTickAt ?? newest`, and `newest` stays `null` when the event has no valid rows. On connect, the backend always sends the full state at once. With an empty priced set that state is `{"prices": []}`, a reachable state: the UI ships a "Your watchlist is empty" panel state. `firstTickAt` therefore never leaves `null`. The Header shows the "live" mode only when `hasFirstTick` is true, so Portfolio value, Cash and Unrealized P&L stay as shimmering skeletons indefinitely, although `GET /api/portfolio` has returned $10,000 cash and no positions.
**Fix:** Keep "the stream has delivered its first event" separate from "the newest price timestamp". For example, add `received: boolean`, set it on any applied event including an empty baseline, and key `hasFirstTick` and `streaming` on it:
```ts
marketStore.setState({ ..., received: true, firstTickAt: state.firstTickAt ?? newest, ... });
// Header: const hasFirstTick = useStore(marketStore, (s) => s.received);
```

### WR-04: The browser's P&L and P&L % drift from the server because the wire `avg_cost` is quantized to 4 dp

**File:** `frontend/lib/portfolio/derive.ts:1-4,103-121`
**Issue:** The module says the browser "shows the same cents as GET /api/portfolio for the same prices". That is not true. The backend stores the weighted average cost unquantized (`trading.py:97`: `new_avg = (held * old_avg + quantity * fill) / new_qty`), and `valuation.py:76-77` computes the cost basis and percent from that full-precision value. The wire `avg_cost` is quantized to 4 dp (`valuation.py:65`), and `derivePortfolio` uses that rounded value.
Example: buy 100 @ $100.00, then 200 @ $100.01. The stored average is 100.00666…, so the server cost basis is $30,002.00, and at $100.00 its P&L is −$2.00. The wire average is 100.0067, so the browser cost basis is $30,002.01 and its P&L is −$2.01. The error grows with quantity (up to qty × $0.00005). The header's P&L and P&L %, the positions table and the heatmap all disagree with what the server reports and with what the Phase 3 LLM will see in its portfolio context.
**Fix:** Either have the backend send `cost_basis` (cent-rounded, from the full-precision average) per position and use it in `derivePortfolio` instead of `productCents(qty4, avg4)`, or quantize `avg_cost` to 4 dp when it is stored, so the wire value is the real value. Update the module comment to match whichever you choose.

### WR-05: Watchlist row is `role="button"` with a nested `<button>`, so assistive tech may hide the remove control

**File:** `frontend/features/watchlist/WatchlistRow.tsx:95-147`
**Issue:** The row `div` has `role="button"` and contains the remove `IconButton`. In WAI-ARIA, `button` has "children presentational: true", so a screen reader may flatten the row's subtree and never expose the remove button as a separate control. axe reports this as `nested-interactive`. The `e.target !== e.currentTarget` keyboard workaround confirms the nesting.
**Fix:** Make the row a non-interactive container (`role="row"`/`listitem`, or a plain `div`). Put the selection on a real `<button>` covering the ticker, sparkline and price area, as `PositionsTable` already does at lines 88-98, with the remove button as a sibling.

## Info

### IN-01: Heatmap tiles are mouse-only

**File:** `frontend/features/heatmap/Heatmap.tsx:228-235`
**Issue:** Each tile is an SVG `<g onClick>` with no `tabIndex`, role or key handler, so keyboard and screen-reader users cannot select a ticker from the heatmap. Other selection paths exist (the watchlist, and the positions table button), so this is not blocking.
**Fix:** Add `role="button"`, `tabIndex={0}`, `aria-label={name}` and an Enter/Space handler to the tile group, or state in the UI-SPEC that the heatmap is pointer-only.

### IN-02: `apiFetch` drops headers passed as a `Headers` instance or tuple array

**File:** `frontend/lib/api/client.ts:30-33`
**Issue:** `{ "Content-Type": ..., ...init?.headers }` spreads `HeadersInit`. A `Headers` object or `[string, string][]` spreads to nothing or to numeric keys. No current caller passes headers, but the Phase 3 chat client might.
**Fix:** `const headers = new Headers(init?.headers); if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");`

### IN-03: Reset failure copy says "Your account was not changed" even when the outcome is unknown

**File:** `frontend/features/reset/ResetDialog.tsx:20,46-47`
**Issue:** On a network error (`ApiError` status 0), the POST may have reached the server and been applied before the response was lost. The dialog still says the account was not changed and does not refetch anything.
**Fix:** Use different copy for status 0 ("Couldn't confirm the reset…"), and call `loadAll()` after any failure so the panels show the real state.

### IN-04: Generality without instantiation: `useThrottledValue`'s `ms <= 0` pass-through branch

**File:** `frontend/hooks/useThrottledValue.ts:18-21,43`
**Category:** necessity
**Issue:** All three production call sites pass positive constants: `MAIN_CHART_THROTTLE_MS = 500` (`MainChart.tsx:153`), `HEAT_COLOR_MS = 1000` (`Heatmap.tsx:108`) and `PNL_TAIL_MS = 1000` (`PnlChart.tsx:95`), from `lib/chartTiming.ts`. Only `useThrottledValue.test.tsx:75` exercises `ms = 0`. It could serve as a tuning switch, which is why this is judgment rather than provable.
**Fix:** Keep it if the perf spike might turn throttling off. Otherwise remove the branch and the `shownAt = null` bookkeeping it needs.

---

_Reviewed: 2026-12-15T20:42:13Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
