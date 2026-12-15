// frontend/lib/portfolio/pnlSeries.ts
// The P&L chart series (PFUI-02, 02-UI-SPEC "P&L chart"): stored snapshots from
// GET /api/portfolio/history on a true time axis, plus the live total as one trailing point.
// Periods when the app was off have no snapshots, so the line breaks there instead of drawing
// a straight line across hours it never saw. Stored history is not evenly dense, though: the
// backend thins old snapshots by age (PLAN.md §7) and downsamples long histories by time
// (PLAN.md §8), so the break threshold follows the spacing expected at each point's age rather
// than a fixed interval (backend/app/services/snapshots.py, which must stay in step with this).
import type { Snapshot } from "@/lib/api/types";

/** The snapshot cadence: one every 60 s while the app runs (PLAN.md §7). */
export const RAW_SNAPSHOT_MS = 60_000;

/** Never break below 5 minutes, which keeps the original rule for data under a day old. */
export const BREAK_FLOOR_MS = 300_000;

/** A gap breaks the line only when it is more than this many times the expected spacing. */
export const BREAK_FACTOR = 3;

/** The GET /api/portfolio/history cap (PLAN.md §8, backend HISTORY_LIMIT). */
export const HISTORY_POINTS = 500;

/** One day in milliseconds. */
export const DAY_MS = 86_400_000;

/** One plotted point: `t` in epoch ms, `v` the total value, or null for a line break. */
export type PnlPoint = { t: number; v: number | null };

/**
 * The spacing the backend cleanup leaves at a given snapshot age: every snapshot under a day,
 * one per 10 minutes under 7 days, one per hour under 30 days, then one per day. The strict
 * comparisons mirror `TIERS` and `keep_ids` in backend/app/services/snapshots.py, where a
 * snapshot exactly one day old is already in the 10-minute tier. A change there must change
 * this function too.
 */
export function slotFor(ageMs: number): number {
  if (ageMs < DAY_MS) return RAW_SNAPSHOT_MS;
  if (ageMs < 7 * DAY_MS) return 600_000;
  if (ageMs < 30 * DAY_MS) return 3_600_000;
  return DAY_MS;
}

/**
 * The widest gap after the point at `olderT` that still draws as a connected line: BREAK_FACTOR
 * times the largest of the raw cadence, the cleanup slot at that point's age (measured against
 * `now`) and the downsample `step`, and never less than BREAK_FLOOR_MS.
 */
export function breakThreshold(olderT: number, now: number, step: number): number {
  return Math.max(
    BREAK_FLOOR_MS,
    BREAK_FACTOR * Math.max(RAW_SNAPSHOT_MS, slotFor(now - olderT), step),
  );
}

/**
 * The plotted series, oldest first. Snapshots are sorted by `recorded_at` (stable, so equal
 * timestamps keep server order; unparseable ones are skipped). When `liveTotal` and `liveAt`
 * are known, the live total is appended as the last point, at least 1 ms after the last
 * snapshot. With no snapshots, a point at `firstTickAt` with the live total is put first so a
 * flat line draws from page load.
 *
 * Two consecutive points get a null midpoint between them, breaking the line, only when their
 * gap is strictly greater than `breakThreshold(older.t, now, step)`:
 * - the older point's age picks its cleanup slot (`slotFor`), measured against `now`: the live
 *   time from the SSE stream when known (the server clock that thinned the data), else the
 *   newest snapshot. The browser clock is never read;
 * - `step` is the snapshots' span / (HISTORY_POINTS - 1), the spacing of a downsampled
 *   response. It applies whatever the snapshot count: a downsampled response can be shorter
 *   than HISTORY_POINTS after de-duplication, so the count cannot tell the cases apart, and for
 *   an undownsampled one the step only widens the threshold to about three plot pixels;
 * - the threshold is BREAK_FACTOR times the larger of those, with BREAK_FLOOR_MS as its floor.
 * The pairs (last snapshot, live tail) and (first tick, live tail) go through the same check.
 */
export function buildPnlSeries(
  snapshots: readonly Snapshot[],
  liveTotal: number | null,
  liveAt: number | null,
  firstTickAt: number | null,
): PnlPoint[] {
  const points: PnlPoint[] = [];
  for (const s of snapshots) {
    const t = Date.parse(s.recorded_at);
    if (Number.isFinite(t) && Number.isFinite(s.total_value)) points.push({ t, v: s.total_value });
  }
  points.sort((a, b) => a.t - b.t); // Array.prototype.sort is stable

  const oldest = points.length > 0 ? points[0].t : null;
  const newest = points.length > 0 ? points[points.length - 1].t : null;
  const step =
    oldest !== null && newest !== null && points.length >= 2
      ? (newest - oldest) / (HISTORY_POINTS - 1)
      : 0;
  const now = liveAt ?? newest ?? 0;

  if (liveTotal !== null && Number.isFinite(liveTotal) && liveAt !== null) {
    const t = newest === null ? liveAt : Math.max(liveAt, newest + 1);
    if (newest === null && firstTickAt !== null && firstTickAt < t) {
      points.push({ t: firstTickAt, v: liveTotal });
    }
    points.push({ t, v: liveTotal });
  }

  const series: PnlPoint[] = [];
  for (const p of points) {
    const prev = series.length > 0 ? series[series.length - 1] : null;
    if (prev !== null && p.t - prev.t > breakThreshold(prev.t, now, step)) {
      series.push({ t: prev.t + (p.t - prev.t) / 2, v: null });
    }
    series.push(p);
  }
  return series;
}

/**
 * The stored points no line segment reaches, oldest first: every non-null point whose
 * neighbours on both sides are null or absent. The chart draws these as dots, so no snapshot
 * stranded between breaks is invisible. With `hasTail`, the last point is the live total, which
 * the live dot already marks, so it is left out. O(n) and pure.
 */
export function isolatedPoints(
  series: readonly PnlPoint[],
  hasTail: boolean,
): (PnlPoint & { v: number })[] {
  const out: (PnlPoint & { v: number })[] = [];
  const end = hasTail ? series.length - 1 : series.length;
  for (let i = 0; i < end; i++) {
    const { t, v } = series[i];
    if (v === null) continue;
    const before = i > 0 ? series[i - 1].v : null;
    const after = i < series.length - 1 ? series[i + 1].v : null;
    if (before === null && after === null) out.push({ t, v });
  }
  return out;
}
