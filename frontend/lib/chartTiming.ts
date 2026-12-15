// frontend/lib/chartTiming.ts
// Chart cadences shared by the main chart and P&L chart (plan 02-08) and the heatmap (plan 02-09),
// per 02-UI-SPEC "Charts" and RESEARCH Pitfall 12. Plan 02-10's profiler spike tunes the values;
// call sites only import the names.

/** Main chart redraw throttle: every tick at the simulator's 2 Hz (the spike may raise it to 1000). */
export const MAIN_CHART_THROTTLE_MS = 500;

/** Heatmap tile colors (P&L %) update at most this often (~1 Hz). */
export const HEAT_COLOR_MS = 1000;

/** Heatmap tile sizes and layout are recomputed at most this often, so tiles never reorder per tick. */
export const TREEMAP_RELAYOUT_MS = 5000;

/** The P&L chart's live trailing point is replaced at most this often (~1 Hz). */
export const PNL_TAIL_MS = 1000;

/** GET /api/portfolio/history is refetched on this interval, in step with the backend's snapshots. */
export const HISTORY_REFRESH_MS = 60_000;
