// frontend/lib/chartTiming.ts
// Chart cadences shared by the main chart and P&L chart (plan 02-08) and the heatmap (plan 02-09),
// per 02-UI-SPEC "Charts" and RESEARCH Pitfall 12. Call sites only import the names.
//
// --- measured 2026-12-15 (plan 02-10 spike, features/perf.spike.test.tsx, FINALLY_PERF=1) ---
// 600 full-state events at 500 ms (every one of 10 tickers moving, 5 positions held, AAPL
// selected, 599 points drawn), React Profiler actualDuration in jsdom with React's development
// build: an upper bound on scripting cost, with no paint or layout. Three runs agreed within 0.1 ms.
//   main chart   median commit 1.1 ms (p95 3.5 ms); per tick, all its commits 4.6 ms (p95 8.7 ms)
//   heatmap      median commit 0.04 ms; ticks with work 0.54 ms (p95 1.8 ms); relayout ticks
//                median 0.87 ms, max 3.4 ms
//   watchlist    median panel commit 1.04 ms for 10 rows, so about 0.10 ms per row
// Decision against the RESEARCH A5 budget (main chart median under 8 ms, a row under 1 ms, a
// relayout under 16 ms): every figure is inside it, so the cadences stay as planned, with the
// main chart redrawing on every tick. Re-run the spike after changing any chart, and confirm in a
// real browser with the React DevTools Profiler (the end-of-phase human check).

/** Main chart redraw throttle: every tick at the simulator's 2 Hz (kept: median 1.1 ms < 8 ms). */
export const MAIN_CHART_THROTTLE_MS = 500;

/** Heatmap tile colors (P&L %) update at most this often (~1 Hz; kept: median 0.54 ms < 8 ms). */
export const HEAT_COLOR_MS = 1000;

/**
 * Heatmap tile sizes and layout are recomputed at most this often, so tiles never reorder per
 * tick (kept: a relayout tick costs at most 3.4 ms, under the 16 ms that would call for 10 s).
 */
export const TREEMAP_RELAYOUT_MS = 5000;

/** The P&L chart's live trailing point is replaced at most this often (~1 Hz). */
export const PNL_TAIL_MS = 1000;

/** GET /api/portfolio/history is refetched on this interval, in step with the backend's snapshots. */
export const HISTORY_REFRESH_MS = 60_000;
