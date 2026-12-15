// frontend/lib/portfolio/pnlSeries.ts
// The P&L chart series (PFUI-02, 02-UI-SPEC "P&L chart"): stored snapshots from
// GET /api/portfolio/history on a true time axis, plus the live total as one trailing point.
// Periods when the app was off have no snapshots, so the line breaks there instead of drawing
// a straight line across hours it never saw.
import type { Snapshot } from "@/lib/api/types";

/** Consecutive points further apart than this get a null between them, breaking the line. */
export const GAP_MS = 300_000;

/** One plotted point: `t` in epoch ms, `v` the total value, or null for a line break. */
export type PnlPoint = { t: number; v: number | null };

/**
 * The plotted series, oldest first. Snapshots are sorted by `recorded_at` (stable, so equal
 * timestamps keep server order; unparseable ones are skipped). When `liveTotal` and `liveAt`
 * are known, the live total is appended as the last point, at least 1 ms after the last
 * snapshot. With no snapshots, a point at `firstTickAt` with the live total is put first so a
 * flat line draws from page load. Points more than GAP_MS apart get a null midpoint between
 * them; points exactly GAP_MS apart stay connected.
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

  if (liveTotal !== null && Number.isFinite(liveTotal) && liveAt !== null) {
    const lastT = points.length > 0 ? points[points.length - 1].t : null;
    const t = lastT === null ? liveAt : Math.max(liveAt, lastT + 1);
    if (lastT === null && firstTickAt !== null && firstTickAt < t) {
      points.push({ t: firstTickAt, v: liveTotal });
    }
    points.push({ t, v: liveTotal });
  }

  const series: PnlPoint[] = [];
  for (const p of points) {
    const prev = series.length > 0 ? series[series.length - 1] : null;
    if (prev !== null && p.t - prev.t > GAP_MS) {
      series.push({ t: prev.t + (p.t - prev.t) / 2, v: null });
    }
    series.push(p);
  }
  return series;
}
