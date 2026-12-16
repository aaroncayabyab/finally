// frontend/lib/market/sparkPath.ts
// Pure sparkline geometry (02-UI-SPEC "Charts", Sparkline row): time maps onto the width, so
// uneven gaps between ticks stay uneven; value maps onto the height with a small inset so the
// stroke is never clipped. No React, so it is cheap to test and to memoize.
import type { Sign } from "@/lib/format";

import type { Point } from "./series";

/** Half the 1.5 px stroke plus a little air, so peaks and troughs are not clipped. */
const INSET = 1.5;

const r2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * An "M x,y L x,y ..." path over the whole series, or null below 2 points. Points are placed
 * by time; when the first and last timestamps are equal they are spread evenly by index. A
 * flat series sits on the vertical midline.
 */
export function sparkPath(
  points: readonly Point[] | undefined,
  width: number,
  height: number,
): string | null {
  if (!points || points.length < 2) return null;
  const n = points.length;
  const t0 = points[0].t;
  const span = points[n - 1].t - t0;
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
  }
  const range = max - min;
  const usable = Math.max(0, height - 2 * INSET);
  const mid = height / 2;

  let d = "";
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const x = span > 0 ? ((p.t - t0) / span) * width : (i / (n - 1)) * width;
    const y = range > 0 ? INSET + ((max - p.v) / range) * usable : mid;
    d += `${i === 0 ? "M" : " L"}${r2(x)},${r2(y)}`;
  }
  return d;
}

/** "up" when the last point is strictly above the first, "down" strictly below, else "flat". */
export function sparkSign(points: readonly Point[] | undefined): Sign {
  if (!points || points.length < 2) return "flat";
  const first = points[0].v;
  const last = points[points.length - 1].v;
  if (last > first) return "up";
  if (last < first) return "down";
  return "flat";
}
