---
phase: 02-trading-workstation-ui
verified: 2026-12-15T20:50:00Z
status: gaps_found
score: 4/5 must-haves verified
covered_files:
  - ".planning/phases/02-trading-workstation-ui/02-01-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-01-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-02-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-02-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-03-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-03-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-04-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-04-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-05-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-05-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-06-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-06-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-07-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-07-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-08-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-08-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-09-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-09-SUMMARY.md"
  - ".planning/phases/02-trading-workstation-ui/02-10-PLAN.md"
  - ".planning/phases/02-trading-workstation-ui/02-10-SUMMARY.md"
  - "frontend/app/globals.css"
  - "frontend/app/layout.tsx"
  - "frontend/app/page.tsx"
  - "frontend/components/Button.tsx"
  - "frontend/components/ChangeChip.tsx"
  - "frontend/components/Dialog.tsx"
  - "frontend/components/FlashPrice.tsx"
  - "frontend/components/Input.tsx"
  - "frontend/components/Panel.tsx"
  - "frontend/components/Skeleton.tsx"
  - "frontend/components/Sparkline.tsx"
  - "frontend/components/StatusDot.tsx"
  - "frontend/components/Toaster.tsx"
  - "frontend/eslint.config.mjs"
  - "frontend/features/Workstation.tsx"
  - "frontend/features/chart/MainChart.tsx"
  - "frontend/features/header/Header.tsx"
  - "frontend/features/heatmap/Heatmap.tsx"
  - "frontend/features/pnl/PnlChart.tsx"
  - "frontend/features/positions/PositionsTable.tsx"
  - "frontend/features/reset/ResetDialog.tsx"
  - "frontend/features/trade/TradeBar.tsx"
  - "frontend/features/watchlist/AddTickerForm.tsx"
  - "frontend/features/watchlist/WatchlistPanel.tsx"
  - "frontend/features/watchlist/WatchlistRow.tsx"
  - "frontend/hooks/useElementSize.ts"
  - "frontend/hooks/useLivePortfolio.ts"
  - "frontend/hooks/useThrottledValue.ts"
  - "frontend/lib/account/accountStore.ts"
  - "frontend/lib/account/actions.ts"
  - "frontend/lib/api/client.ts"
  - "frontend/lib/api/endpoints.ts"
  - "frontend/lib/api/types.ts"
  - "frontend/lib/chartTiming.ts"
  - "frontend/lib/cn.ts"
  - "frontend/lib/format.ts"
  - "frontend/lib/market/marketStore.ts"
  - "frontend/lib/market/priceStream.ts"
  - "frontend/lib/market/series.ts"
  - "frontend/lib/market/sparkPath.ts"
  - "frontend/lib/portfolio/derive.ts"
  - "frontend/lib/portfolio/heatmap.ts"
  - "frontend/lib/portfolio/pnlSeries.ts"
  - "frontend/lib/ui/selectionStore.ts"
  - "frontend/lib/ui/toastStore.ts"
  - "frontend/lib/validation.ts"
  - "frontend/next.config.ts"
  - "frontend/testing/fakeEventSource.ts"
  - "frontend/testing/mockApi.ts"
  - "frontend/vitest.config.mts"
  - "frontend/vitest.setup.ts"
covered_digest: "v4:sha256:8b370e2271964753aa3275d8591378b9414db6251f31cea4e67f536144b8a94e"
behavior_unverified: 0
overrides_applied: 0
gaps:
  - truth: "The P&L chart plots total value on a true time scale and ends at the live header total (ROADMAP SC4, PFUI-02)"
    status: partial
    reason: >
      buildPnlSeries breaks the line with a null between any two points more than a fixed
      GAP_MS = 300000 (5 min) apart, and PnlChart draws with connectNulls={false} and dot={false}.
      The backend contract (PLAN.md section 7) thins snapshots older than 1 day to one per 10 min
      (1 to 7 days), one per hour (7 to 30 days) and one per day beyond, and GET /api/portfolio/history
      downsamples to 500 points evenly spaced by time (step = span/499, above 5 min once the history
      spans about 41.6 h). Every adjacent pair in those regions is more than 5 min apart, so each point
      is isolated between nulls and nothing is drawn; only the live ReferenceDot remains. With a
      persistent volume (by design) this is ordinary use after the first day or two. pnlSeries.test.ts
      only covers evenly spaced fresh data, so the suite stays green. Independently confirmed by
      reading pnlSeries.ts (line 9, 44-51), PnlChart.tsx (line 192, 197) and the review of
      backend/app/services/snapshots.py; same finding as 02-REVIEW.md CR-01.
    artifacts:
      - path: "frontend/lib/portfolio/pnlSeries.ts"
        issue: "Fixed 5-minute gap threshold does not follow the backend's thinned and downsampled spacing"
      - path: "frontend/features/pnl/PnlChart.tsx"
        issue: "Renders the series with connectNulls={false}, so the broken series draws no line"
    missing:
      - "Make the break threshold follow expected spacing (age tier slot and the downsample step), e.g. break only when a gap exceeds about 3x the expected spacing for that age"
      - "Tests with 10-minute and 1-hour spaced snapshots and a 500-point history spanning 3 days that assert no null breaks"
human_verification:
  - test: "Open http://localhost:8000 (backend serving frontend/out) in a real browser and watch the default 10-ticker watchlist for 30 s"
    expected: "Prices stream; cells flash green or red only when the displayed price changes, never on first paint; sparklines fill in; daily change chips show signed values; one ticker is selected by default and clicking another swaps the main chart, showing 'warming up' while sparse"
    why_human: "Live SSE through the real server, CSS animation and perception cannot be checked in jsdom; the executors deferred it because the sandbox could not bind a port"
  - test: "Stop the backend while the page is open, wait 20 s, restart it, and do not reload"
    expected: "Status pill goes green to yellow/red and back to green on its own with backoff; no flash storm on the baseline event; flashes pause while offline"
    why_human: "Real EventSource reconnect and backoff timing across a real server restart (unit tests drive a fake EventSource)"
  - test: "Emulate prefers-reduced-motion: reduce and watch a price tick, open the reset dialog and a toast"
    expected: "Flash is a static 500 ms color with no fade, shimmer and pulse are static, dialog and toast do not animate"
    why_human: "Media-query behavior is only checkable in a browser (CSS block exists at globals.css lines 218-250)"
  - test: "Resize to 1280, 1024 and 768 px wide (tablet) and with a 7-figure portfolio total"
    expected: "Layout stays usable; at 768 to about 950 px the header stats do not clip or overlap (02-UI-REVIEW flags that the header only wraps below md, not lg)"
    why_human: "jsdom has no layout engine; 02-UI-REVIEW predicts a tablet clip in 768 to 950 px that nothing has rendered"
  - test: "Buy 2 shares, then attempt an oversized sell, using the trade bar against the real backend"
    expected: "Buy confirms with the server fill price, cash drops, position row, heatmap tile and header update; the oversized sell shows 'Insufficient shares' inline and nothing changes"
    why_human: "End-to-end browser flow; the API half was spot-checked here in process"
  - test: "Hold 1, 5 and 15 positions and watch the heatmap for a minute"
    expected: "Tiles stay legible and do not reorder between ticks; one position fills the plot; tooltip, hover and selection look right"
    why_human: "Squarified layout and legibility need real dimensions (02-09-SUMMARY deferred this)"
  - test: "Use Reset account from the header (confirm, then cancel path) after trading and after removing watchlist tickers"
    expected: "Dialog confirms; afterwards $10,000 cash, no positions, default watchlist in PLAN order and a fresh P&L chart"
    why_human: "Full reset flow in the built app"
  - test: "Profile a 10-ticker, 15-position session for 2 minutes in browser devtools"
    expected: "No dropped-frame storms; sparklines, heatmap and charts update without layout thrash"
    why_human: "Performance feel; the perf spike test is opt-in (FINALLY_PERF=1) and jsdom-based"
---

# Phase 2: Trading Workstation UI Verification Report

**Phase Goal:** A user who opens the app sees a polished, live, dark "modern fintech" workstation, and can watch prices, trade, manage the watchlist and reset without leaving the UI.
**Verified:** 2026-12-15T20:50:00Z
**Status:** gaps_found
**Re-verification:** No, initial verification

## Goal Achievement

The workstation exists, is built, is served by the backend at `/`, and the watch, trade, watchlist-management and reset paths are implemented and wired end to end with strong test coverage. One roadmap-contract truth, the P&L chart over real multi-day history, fails on logic that is observable in the code: the chart goes blank whenever the stored history is older than about a day. Everything else passes or is routed to human verification.

### Observable Truths (ROADMAP Success Criteria)

| #   | Truth | Status | Evidence |
| --- | ----- | ------ | -------- |
| 1 | Backend-served app at localhost:8000 shows the default watchlist; prices live; flash only when the displayed price changes (never first paint or after reconnect); change %, sparklines; default ticker selected; clicking switches the main chart (time axis, "warming up") | VERIFIED (warning WR-02, human items) | `GET /` returns 200 from `frontend/out` via TestClient, watchlist returns the 10 tickers in PLAN order. `FlashPrice.tsx` compares displayed text, skips first paint, skips epoch changes (baseline), pauses when not connected; `livePrice.test.tsx` and `resilience.test.tsx` exercise these (consecutive restarts, rounding-equal strings, baseline). `SelectionSync` selects the first ticker by default. Live rendering in a browser is a human item. The main-chart price flashing on ticker switch (WR-02, confirmed: `MainChart.tsx:273` has no `key`) is a warning, not a contract failure. |
| 2 | Header shows live total, cash, connection dot green/yellow/red; if the backend drops and returns the app reconnects with backoff, no reload | VERIFIED (human item for a real restart) | `Header.tsx` derives stats from `useLivePortfolio` and `StatusDot`. `priceStream.ts` implements status (connected, reconnecting on CONNECTING, disconnected on CLOSED), a reference-counted EventSource, and backoff 1, 2, 4, 8, 15 s capped, reset on open. `priceStream.test.ts` (backoff schedule, reset, StrictMode refcount) and `resilience.test.tsx` (recovery, no reconnect flash) pass. |
| 3 | Buy and sell from the trade bar (green Buy, red Sell, client validation, locked in flight, inline server errors); positions table, heatmap and header total then update; live values computed in the browser from the stream | VERIFIED (warning WR-04) | `TradeBar.tsx` plus 20+ tests (validation, one order per click, double-click guard, server `detail` verbatim, prefill). `actions.trade` posts then refetches portfolio and history. `derive.ts` (BigInt cents) with `useLivePortfolio` values header, positions table and heatmap from marketStore prices. In process, `POST /api/portfolio/trade` buy returned 200 at the cached price and an oversized sell returned `{"detail":"Insufficient shares"}`. WR-04 (cent-level drift of browser P&L vs server for multi-lot positions because the wire `avg_cost` is quantized to 4 dp) is a warning. |
| 4 | P&L chart plots total value on a true time scale and ends at the live header total; add and remove watchlist tickers with inline errors; reset after confirming in a dialog, after which every panel shows fresh state | PARTIAL: FAILED for the P&L chart over multi-day history; watchlist and reset VERIFIED | Watchlist add/remove (`AddTickerForm`, `WatchlistPanel`, `actions`) and `ResetDialog` (+ `resetAccount` replaces portfolio, refetches watchlist and history; 12 tests incl. stale-refetch race) are wired and tested. The P&L chart uses a numeric time axis and a live tail, but `GAP_MS = 300000` makes the line vanish for history older than about a day (see Gaps). The tail is throttled 1 s (`PNL_TAIL_MS`), so the right edge can trail the header by up to 1 s (acceptable). |
| 5 | Every panel has loading, empty, error states; tabular figures, explicit signs, "—" for missing; PLAN colors in approved modern-fintech style; reduced motion respected; desktop-first and usable on tablet | VERIFIED for code (human items for layout and motion) | Panel states present (`PanelState`, skeletons, error with Retry, empty copy) across watchlist, heatmap, positions, charts. `globals.css` has the PLAN colors (`#ecad0a`, `#209dd7`, `#753991`), tokens and a `prefers-reduced-motion` block. `format.ts` shared formatters and `DASH`. Tablet header wrap breakpoint (md vs lg) is flagged by `02-UI-REVIEW.md` and cannot be judged without a render: human item. WR-03 (header skeletons never clear on a fresh load with nothing priced) is a warning against the empty state. |

**Score:** 4/5 truths verified (0 behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
| -------- | -------- | ------ | ------- |
| `frontend/out/` (static export) | Built export served by FastAPI | VERIFIED | `index.html` present; bundle contains `/api/stream/prices` and "Reset account"; served 200 at `/` with security headers |
| `frontend/lib/market/{priceStream,marketStore,series}.ts` | SSE client, store, ring buffer | VERIFIED | Substantive, wired from `Workstation` (`connectPrices`) and all price components |
| `frontend/lib/account/{accountStore,actions}.ts` | Server state with last-request-wins and mutations | VERIFIED | Wired from every panel |
| `frontend/lib/portfolio/{derive,heatmap,pnlSeries}.ts` | Valuation, treemap layout, P&L series | derive and heatmap VERIFIED; pnlSeries PARTIAL | See CR-01 |
| `frontend/features/*` (Header, WatchlistPanel, MainChart, Heatmap, PnlChart, PositionsTable, TradeBar, ResetDialog) | All panels | VERIFIED (exist, substantive, wired in `Workstation.tsx`) | PnlChart output defective for old history |
| `frontend/components/*` | Primitives, FlashPrice, Sparkline, StatusDot, Dialog, Toaster | VERIFIED | |
| `backend/app/api/headers.py` | Anti-framing headers on every response | VERIFIED | `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` observed on `GET /`; pure ASGI so SSE is not buffered |

### Key Link Verification

| From | To | Via | Status | Details |
| ---- | -- | --- | ------ | ------- |
| `Workstation` | `/api/stream/prices` | `connectPrices()` in effect | WIRED | Single ref-counted EventSource |
| SSE event | all price cells | `applyEvent` into `marketStore` | WIRED | Per-ticker row identity kept so only changed tickers re-render |
| `TradeBar` | `POST /api/portfolio/trade` | `actions.trade` then refetch | WIRED | |
| `WatchlistPanel`/`AddTickerForm` | `/api/watchlist` | `addTicker`, `removeTicker` | WIRED | |
| `ResetDialog` | `POST /api/portfolio/reset` | `resetAccount` | WIRED | |
| `PnlChart` | `GET /api/portfolio/history` | `useHistoryResource`, 60 s interval | WIRED | Series built by a defective gap rule (gap) |
| Header and tables | live prices | `useLivePortfolio` | WIRED | |
| FastAPI | static export | `app.frontend("/", directory=frontend/out)` | WIRED | `/api/*` wins; unknown `/api` path returns JSON 404 |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
| -------- | ------------- | ------ | ------------------ | ------ |
| Watchlist price cells and sparklines | `prices`, `series` | SSE `marketStore` | Yes | FLOWING |
| Header stats, positions, heatmap | `LivePortfolio` | `accountStore.portfolio` + `marketStore.prices` | Yes | FLOWING |
| P&L chart | `buildPnlSeries(history, tail)` | `GET /api/portfolio/history` | Real data reaches the series, but the gap rule drops the line for old history | DEFECTIVE |
| Header when nothing is priced | `firstTickAt` | SSE | Stays null on an empty first event (WR-03) | STATIC skeleton in that state |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
| -------- | ------- | ------ | ------ |
| Frontend unit suite | `npx vitest run` (once) | 29 files passed, 1 skipped; 354 passed, 1 skipped | PASS |
| Typecheck | `npx tsc --noEmit` | no output | PASS |
| Lint | `npx eslint` | no output | PASS |
| App served and API contract | in-process `TestClient`: `GET /`, `/api/watchlist`, `/api/portfolio`, trade, oversized sell, reset, unknown `/api/nope` | 200 with security headers; 10 tickers in PLAN order; $10,000 portfolio; buy 200 at 190.0; sell 400 `Insufficient shares`; reset restores state; JSON 404 | PASS |
| Live SSE in a browser, flash, reconnect, reduced motion, layout | needs a bound port and a browser | not runnable here | SKIP, see human verification |

Backend pytest (318) and the Phase 1 regression (262) were reported green by the orchestrator and were not re-run.

### Probe Execution

SKIPPED: no probes declared in any Phase 2 plan.

### Requirements Coverage

All 17 Phase 2 IDs appear in the PLAN `requirements` frontmatter and in ROADMAP/REQUIREMENTS traceability. No orphaned Phase 2 IDs: REQUIREMENTS.md maps exactly UI-01..UI-09, MKT-01..MKT-04 and PFUI-01..PFUI-04 to Phase 2.

| Requirement | Source Plan(s) | Description | Status | Evidence |
| ----------- | -------------- | ----------- | ------ | -------- |
| UI-01 | 02-01, 02-02, 02-04, 02-05 | Next.js static export, Tailwind, modern-fintech dark theme, PLAN colors | SATISFIED | `globals.css` tokens, `out/` built, served at `/` |
| UI-02 | 02-02, 02-06, 02-07 | Tabular figures, shared formatters, signs, "—" for null | SATISFIED | `format.ts`, `ChangeChip`, `withGlyph`, tests |
| UI-03 | 02-01, 02-06 | EventSource, ~600-point ring buffer, per-ticker re-render | SATISFIED | `priceStream.ts`, `series.ts`, `marketStore.ts` |
| UI-04 | 02-03, 02-07 | Header live total, cash, connection dot | SATISFIED (WR-03 edge) | `Header.tsx`, `StatusDot.tsx` |
| UI-05 | 02-01, 02-10 | Reconnect with backoff, no reload | SATISFIED | `priceStream.ts`, `resilience.test.tsx`; real restart is a human item |
| UI-06 | 02-03, 02-10 | Reset from header after confirmation | SATISFIED | `ResetDialog.tsx`, tests |
| UI-07 | 02-02, 02-05, 02-10 | Loading, empty, error states; desktop-first, tablet usable | SATISFIED in code; tablet header wrap NEEDS HUMAN | See human item 4; WR-03 |
| UI-08 | 02-03, 02-07 | Browser-computed totals, refetch after trade and reset | SATISFIED (WR-04 cents) | `derive.ts`, `actions.ts` |
| UI-09 | 02-02, 02-10 | Reduced motion | SATISFIED in CSS; NEEDS HUMAN to observe | `globals.css` media block |
| MKT-01 | 02-06 | Watchlist symbol, price, change %, sparkline | SATISFIED | `WatchlistRow.tsx`, `Sparkline.tsx` |
| MKT-02 | 02-06 | Flash rules | SATISFIED | `FlashPrice.tsx` + tests |
| MKT-03 | 02-03, 02-06 | Add with validation and inline errors, remove | SATISFIED (WR-05 a11y) | `AddTickerForm.tsx`, `actions.ts` |
| MKT-04 | 02-03, 02-05, 02-06, 02-08 | Selection, main chart, default selection, warming up | SATISFIED (WR-01, WR-02 warnings) | `selectionStore.ts`, `MainChart.tsx` |
| PFUI-01 | 02-09, 02-10 | Stable heatmap with tiles, colors, tooltip, empty state | SATISFIED in code (IN-01 keyboard); layout NEEDS HUMAN | `Heatmap.tsx`, `lib/portfolio/heatmap.ts` |
| PFUI-02 | 02-08 | P&L chart on true time scale, live last point, refetch every 60 s | BLOCKED for multi-day history | CR-01 |
| PFUI-03 | 02-07 | Positions table, live, empty state, row select | SATISFIED | `PositionsTable.tsx` |
| PFUI-04 | 02-03, 02-07 | Trade bar with validation, in-flight lock, inline errors | SATISFIED | `TradeBar.tsx` + tests |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `frontend/lib/portfolio/pnlSeries.ts` | 9, 44-51 | Constant gap threshold vs. backend-thinned data (CR-01) | Blocker | P&L chart blank for history older than about a day |
| `frontend/features/watchlist/WatchlistPanel.tsx` / `Workstation.tsx` | 84-104 / 32-51 | `SelectionSync` reconciles before `onRemove` can apply the "row that took its place" rule (WR-01) | Warning | Removing the selected row selects the first row, not the neighbor; still a valid selection |
| `frontend/features/chart/MainChart.tsx` | 273 | `FlashPrice` reused across tickers without `key` (WR-02, confirmed) | Warning | Cross-ticker flash gives false direction info |
| `frontend/lib/market/marketStore.ts` | 121-126 | `firstTickAt` stays null on an empty first event (WR-03, confirmed) | Warning | Header skeletons never clear on load with nothing priced; reachable only on a fresh page load after removing every ticker with no positions (a running session keeps its earlier `firstTickAt`) |
| `frontend/lib/portfolio/derive.ts` | 103-121 | Browser P&L uses 4-dp wire `avg_cost` (WR-04) | Warning | Cents-level drift for multi-lot positions; module comment overstates parity |
| `frontend/features/watchlist/WatchlistRow.tsx` | 97, 136 | `role="button"` row containing a button (WR-05, confirmed) | Warning | Remove control may be hidden from assistive tech |
| `frontend/features/heatmap/Heatmap.tsx` | ~228 | SVG tiles mouse-only (IN-01, confirmed: no tabIndex/role/key handler) | Info | Selection also available via watchlist and positions |
| IN-02, IN-03, IN-04 | | `apiFetch` headers, reset copy, `ms <= 0` branch | Info | Not goal-affecting |

No debt markers (TBD/FIXME/XXX) triage was needed beyond the reviewed set; the advisory reviews (02-SECURITY.md 32/32 closed, 02-UI-REVIEW.md 19/24) were read and treated as inputs, not evidence.

### Human Verification Required

See the `human_verification` list in the frontmatter. In summary: live SSE in a browser at port 8000, backend stop/restart recovery, reduced motion, layout at 1280/1024/768 px including the tablet header wrap and a 7-figure total, a real buy and oversized sell, heatmap legibility with 1/5/15 positions, the full reset flow, and browser profiling. 02-UI-REVIEW's three top fixes (header wrap breakpoint, heatmap keyboard access, offline state in the main-chart caption) are advisory and are folded into these checks.

### Gaps Summary

One blocker. The P&L chart (ROADMAP SC4 / PFUI-02) is correct for a fresh container but breaks in the normal long-running case that the backend contract explicitly produces (thinned and downsampled snapshots spaced more than 5 minutes apart). `buildPnlSeries` should derive its break threshold from the expected spacing instead of a constant, with tests for 10-minute, hourly and 500-point multi-day histories. This is not deferred to Phase 3 or 4 (neither covers it). It is a small, focused fix suitable for `/gsd-plan-phase 2 --gaps`.

Review findings WR-01, WR-02, WR-03, WR-04 and WR-05 and IN-01..IN-04 do not defeat a must-have or the phase goal. They are recorded as warnings and are worth fixing in the same gap-closure round (WR-02 is a one-line `key={selected}`; WR-03 is a small store flag; WR-01 is a reorder of the selection move before the refetch).

---

_Verified: 2026-12-15T20:50:00Z_
_Verifier: Claude (gsd-verifier)_
