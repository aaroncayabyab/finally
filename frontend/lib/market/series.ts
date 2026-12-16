// frontend/lib/market/series.ts
// Per-ticker price history accumulated from SSE since page load (PLAN.md §10 ring buffer).
// Series are immutable arrays, so a changed ticker gets a new array and an unchanged ticker
// keeps its old one: React can compare them by reference.

/** About 5 minutes of ticks at ~500 ms (PLAN.md §10). */
export const SERIES_CAPACITY = 600;

/** One price sample: `t` in epoch milliseconds (from the SSE timestamp), `v` the price. */
export type Point = { t: number; v: number };

/** A new array with `point` appended and the oldest points dropped beyond `capacity`. */
export function appendCapped(
  series: readonly Point[] | undefined,
  point: Point,
  capacity: number = SERIES_CAPACITY,
): readonly Point[] {
  const prev = series ?? [];
  const keep = Math.max(0, capacity - 1);
  const start = Math.max(0, prev.length - keep);
  const next = prev.slice(start);
  next.push(point);
  return next;
}
