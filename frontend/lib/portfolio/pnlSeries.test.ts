// frontend/lib/portfolio/pnlSeries.test.ts
// The P&L chart series (PFUI-02): stored snapshots oldest first on a true time axis, the live
// total as one trailing point that is always last, and a null between two points only when their
// gap is more than three times the spacing expected at the older point's age (the backend cleanup
// tier, or the history downsample step), and never below a 5-minute floor, so the line breaks
// across real outages but not across thinned or downsampled history.
import { describe, expect, it } from "vitest";

import type { Snapshot } from "@/lib/api/types";

import {
  BREAK_FLOOR_MS,
  breakThreshold,
  buildPnlSeries,
  DAY_MS,
  isolatedPoints,
  type PnlPoint,
  slotFor,
} from "./pnlSeries";

const T0 = Date.parse("2026-12-15T15:00:00.000Z");

const snap = (t: number, v: number): Snapshot => ({
  total_value: v,
  recorded_at: new Date(t).toISOString(),
});

describe("buildPnlSeries", () => {
  it("keeps two fresh snapshots exactly BREAK_FLOOR_MS apart connected", () => {
    expect(BREAK_FLOOR_MS).toBe(300_000);
    const series = buildPnlSeries([snap(T0, 100), snap(T0 + 300_000, 101)], null, null, null);
    expect(series).toEqual([
      { t: T0, v: 100 },
      { t: T0 + 300_000, v: 101 },
    ]);
  });

  it("puts one null point between fresh snapshots more than BREAK_FLOOR_MS apart", () => {
    const series = buildPnlSeries([snap(T0, 100), snap(T0 + 300_001, 101)], null, null, null);
    expect(series).toHaveLength(3);
    expect(series[0]).toEqual({ t: T0, v: 100 });
    expect(series[1].v).toBeNull();
    expect(series[1].t).toBeGreaterThan(T0);
    expect(series[1].t).toBeLessThan(T0 + 300_001);
    expect(series[2]).toEqual({ t: T0 + 300_001, v: 101 });
  });

  it("sorts snapshots oldest first and keeps server order for equal timestamps", () => {
    const series = buildPnlSeries(
      [snap(T0 + 120_000, 3), snap(T0, 1), snap(T0 + 60_000, 2), snap(T0 + 60_000, 22)],
      null,
      null,
      null,
    );
    expect(series).toEqual([
      { t: T0, v: 1 },
      { t: T0 + 60_000, v: 2 },
      { t: T0 + 60_000, v: 22 },
      { t: T0 + 120_000, v: 3 },
    ]);
  });

  it("appends the live total as the last point, and a new call replaces it", () => {
    const snaps = [snap(T0, 10_000), snap(T0 + 60_000, 10_010)];
    const first = buildPnlSeries(snaps, 10_020, T0 + 61_000, T0);
    expect(first).toHaveLength(3);
    expect(first[2]).toEqual({ t: T0 + 61_000, v: 10_020 });

    const second = buildPnlSeries(snaps, 10_025, T0 + 62_000, T0);
    expect(second).toHaveLength(3);
    expect(second[2]).toEqual({ t: T0 + 62_000, v: 10_025 });
    expect(second.filter((p) => p.v === 10_020)).toHaveLength(0);
  });

  it("moves a live time earlier than the last snapshot to just after it", () => {
    const series = buildPnlSeries([snap(T0, 10_000)], 10_005, T0 - 5_000, T0 - 10_000);
    expect(series).toEqual([
      { t: T0, v: 10_000 },
      { t: T0 + 1, v: 10_005 },
    ]);
  });

  it("draws a flat line from the first tick to now when no snapshot is stored", () => {
    const T1 = T0 + 30_000;
    expect(buildPnlSeries([], 10_000, T1, T0)).toEqual([
      { t: T0, v: 10_000 },
      { t: T1, v: 10_000 },
    ]);
  });

  it("joins a single snapshot to the live tail", () => {
    expect(buildPnlSeries([snap(T0, 10_000)], 10_012, T0 + 45_000, T0 - 1_000)).toEqual([
      { t: T0, v: 10_000 },
      { t: T0 + 45_000, v: 10_012 },
    ]);
  });

  it("omits the tail when the live total is null", () => {
    expect(buildPnlSeries([snap(T0, 10_000)], null, T0 + 45_000, T0)).toEqual([
      { t: T0, v: 10_000 },
    ]);
    expect(buildPnlSeries([], null, T0 + 45_000, T0)).toEqual([]);
  });

  it("breaks the line before a live tail that comes long after the last snapshot", () => {
    const series = buildPnlSeries([snap(T0, 10_000)], 10_100, T0 + 3_600_000, T0 + 3_590_000);
    expect(series.map((p) => p.v)).toEqual([10_000, null, 10_100]);
    expect(series[2].t).toBe(T0 + 3_600_000);
  });

  it("skips snapshots whose timestamp cannot be parsed", () => {
    const bad: Snapshot = { total_value: 5, recorded_at: "not a time" };
    expect(buildPnlSeries([bad, snap(T0, 10_000)], null, null, null)).toEqual([
      { t: T0, v: 10_000 },
    ]);
  });
});

const NOW = T0;
const HOUR = 3_600_000;

/** `count` snapshots spread evenly by time over `span`, the newest at `now`, valued 10_000 + k. */
function evenHistory(now: number, span: number, count = 500): Snapshot[] {
  return Array.from({ length: count }, (_, k) =>
    snap(now - span + (span * k) / (count - 1), 10_000 + k),
  );
}

/** Times every 60 s from `from` to `to`, both included: the raw snapshot cadence. */
function minutes(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = from; t <= to; t += 60_000) out.push(t);
  return out;
}

/** Times `step` apart, `count` of them, starting at `from`. */
function spaced(from: number, step: number, count: number): number[] {
  return Array.from({ length: count }, (_, k) => from + step * k);
}

const snapsAt = (times: readonly number[]): Snapshot[] => times.map((t, k) => snap(t, 10_000 + k));

const nulls = (series: readonly PnlPoint[]) => series.filter((p) => p.v === null);

/** The null points between two snapshots, with no live tail and the live time at NOW. */
const pairBreaks = (older: number, gap: number) =>
  nulls(buildPnlSeries(snapsAt([older, older + gap]), null, NOW, null));

/**
 * What GET /api/portfolio/history returns for raw snapshot times at `now`: a test-only mirror
 * of backend/app/services/snapshots.py. First `keep_ids` (the first and latest times, every time
 * under a day old, and the last time in each UTC-aligned slot of its age tier, with strict
 * comparisons), then `downsample_by_time` with the 500-point limit (the first and last, plus the
 * time nearest each evenly spaced target, a tie picking the earlier, duplicates dropped).
 */
function backendHistory(raw: number[], now: number): Snapshot[] {
  const sorted = [...raw].sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const keep = new Set<number>([0, sorted.length - 1]);
  const lastInSlot = new Map<string, number>();
  sorted.forEach((t, i) => {
    const age = now - t;
    if (age < DAY_MS) {
      keep.add(i);
      return;
    }
    const slotMs = age < 7 * DAY_MS ? 600_000 : age < 30 * DAY_MS ? 3_600_000 : DAY_MS;
    lastInSlot.set(`${slotMs}:${Math.floor(t / slotMs)}`, i); // ascending: the last write wins
  });
  for (const i of lastInSlot.values()) keep.add(i);
  const kept = [...keep].sort((a, b) => a - b).map((i) => sorted[i]);

  const LIMIT = 500;
  if (kept.length <= LIMIT) return snapsAt(kept);
  const first = kept[0];
  const span = kept[kept.length - 1] - first;
  const chosen = new Set<number>([0, kept.length - 1]);
  for (let k = 1; k < LIMIT - 1; k++) {
    const target = first + (span * k) / (LIMIT - 1);
    let lo = 0;
    let hi = kept.length; // bisect_left: the first index at or after the target
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (kept[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    if (i > 0 && (i === kept.length || target - kept[i - 1] <= kept[i] - target)) i -= 1;
    chosen.add(i);
  }
  return snapsAt([...chosen].sort((a, b) => a - b).map((i) => kept[i]));
}

/** The 3-day, 500-point history with every point strictly inside each (from, to) removed. */
function withHoles(holes: readonly [number, number][]): Snapshot[] {
  return evenHistory(NOW, 3 * DAY_MS).filter((s) => {
    const t = Date.parse(s.recorded_at);
    return !holes.some(([from, to]) => t > from && t < to);
  });
}

describe("long histories", () => {
  it("draws a 3-day, 500-point history with a live tail as one unbroken line", () => {
    const series = buildPnlSeries(evenHistory(NOW, 3 * DAY_MS), 10_500, NOW + 30_000, null);
    expect(series).toHaveLength(501);
    expect(series.filter((p) => p.v === null)).toHaveLength(0);
  });
});

describe("slotFor and breakThreshold", () => {
  it("mirrors the backend cleanup tiers with strict age comparisons", () => {
    expect(slotFor(DAY_MS - 1)).toBe(60_000);
    expect(slotFor(DAY_MS)).toBe(600_000);
    expect(slotFor(7 * DAY_MS - 1)).toBe(600_000);
    expect(slotFor(7 * DAY_MS)).toBe(3_600_000);
    expect(slotFor(30 * DAY_MS - 1)).toBe(3_600_000);
    expect(slotFor(30 * DAY_MS)).toBe(DAY_MS);
  });

  it("is three times the expected spacing at the older point's age, never below 5 minutes", () => {
    expect(breakThreshold(NOW, NOW, 0)).toBe(300_000);
    expect(breakThreshold(NOW - 2 * DAY_MS, NOW, 0)).toBe(1_800_000);
    expect(breakThreshold(NOW - 10 * DAY_MS, NOW, 0)).toBe(10_800_000);
    expect(breakThreshold(NOW - 40 * DAY_MS, NOW, 0)).toBe(3 * DAY_MS);
    expect(breakThreshold(NOW, NOW, 2_000_000)).toBe(6_000_000);
  });
});

describe("tier boundaries", () => {
  it("keeps a gap of exactly 30 minutes after a 2-day-old point connected", () => {
    expect(pairBreaks(NOW - 2 * DAY_MS, 1_800_000)).toHaveLength(0);
  });

  it("breaks a gap 1 ms over 30 minutes after a 2-day-old point", () => {
    expect(pairBreaks(NOW - 2 * DAY_MS, 1_800_001)).toHaveLength(1);
  });

  it("puts a point exactly one day old in the 10-minute tier, as backend keep_ids does", () => {
    expect(pairBreaks(NOW - DAY_MS, 1_500_000)).toHaveLength(0);
    expect(pairBreaks(NOW - DAY_MS + 1, 1_500_000)).toHaveLength(1);
  });
});

describe("thinned and downsampled histories", () => {
  it("draws 10-minute snapshots aged 1 to 7 days without breaks", () => {
    const times = spaced(NOW - 6 * DAY_MS, 600_000, 289);
    expect(nulls(buildPnlSeries(snapsAt(times), null, NOW, null))).toHaveLength(0);
  });

  it("draws hourly snapshots aged 7 to 30 days without breaks", () => {
    const times = spaced(NOW - 20 * DAY_MS, HOUR, 289);
    expect(nulls(buildPnlSeries(snapsAt(times), null, NOW, null))).toHaveLength(0);
  });

  it("draws daily snapshots older than 30 days without breaks", () => {
    const times = spaced(NOW - 60 * DAY_MS, DAY_MS, 30);
    expect(nulls(buildPnlSeries(snapsAt(times), null, NOW, null))).toHaveLength(0);
  });

  it.each([
    ["3 days", 3],
    ["40 days", 40],
  ])("draws %s of continuous 60 s snapshots, thinned and downsampled, unbroken", (_, days) => {
    const raw = minutes(NOW - days * DAY_MS, NOW);
    const history = backendHistory(raw, NOW);
    expect(history.length).toBeLessThanOrEqual(500);
    expect(history[0].recorded_at).toBe(new Date(raw[0]).toISOString());
    expect(history[history.length - 1].recorded_at).toBe(new Date(NOW).toISOString());

    const series = buildPnlSeries(history, 10_500, NOW + 30_000, null);
    expect(nulls(series)).toHaveLength(0);
    expect(series).toHaveLength(history.length + 1);
  });
});

describe("outages", () => {
  it("breaks a 500-point history once inside each of a 4-hour and a 3-hour hole", () => {
    const old: [number, number] = [NOW - 2 * DAY_MS, NOW - 2 * DAY_MS + 4 * HOUR];
    const fresh: [number, number] = [NOW - 10 * HOUR, NOW - 7 * HOUR];
    const series = buildPnlSeries(withHoles([old, fresh]), 10_500, NOW + 30_000, null);

    const breaks = nulls(series);
    expect(breaks).toHaveLength(2);
    expect(breaks[0].t).toBeGreaterThan(old[0]);
    expect(breaks[0].t).toBeLessThan(old[1]);
    expect(breaks[1].t).toBeGreaterThan(fresh[0]);
    expect(breaks[1].t).toBeLessThan(fresh[1]);
  });

  it("breaks a 40-day backend history once across a 2-day outage aged 12 to 14 days", () => {
    const raw = [
      ...minutes(NOW - 40 * DAY_MS, NOW - 14 * DAY_MS),
      ...minutes(NOW - 12 * DAY_MS, NOW),
    ];
    const series = buildPnlSeries(backendHistory(raw, NOW), 10_500, NOW + 30_000, null);

    const breaks = nulls(series);
    expect(breaks).toHaveLength(1);
    expect(breaks[0].t).toBeGreaterThan(NOW - 14 * DAY_MS);
    expect(breaks[0].t).toBeLessThan(NOW - 12 * DAY_MS);
  });

  it("breaks once between a Monday session and a Wednesday session", () => {
    const raw = [
      ...minutes(NOW - 2 * DAY_MS - 8 * HOUR, NOW - 2 * DAY_MS),
      ...minutes(NOW - 8 * HOUR, NOW),
    ];
    const series = buildPnlSeries(backendHistory(raw, NOW), 10_500, NOW + 30_000, null);

    const breaks = nulls(series);
    expect(breaks).toHaveLength(1);
    expect(breaks[0].t).toBeGreaterThan(NOW - 2 * DAY_MS);
    expect(breaks[0].t).toBeLessThan(NOW - 8 * HOUR);
    expect(isolatedPoints(series, true)).toEqual([]);
  });

  it("breaks before a live tail that comes two days after a single snapshot", () => {
    const series = buildPnlSeries([snap(NOW - 2 * DAY_MS, 10_000)], 10_100, NOW, null);
    expect(series.map((p) => p.v)).toEqual([10_000, null, 10_100]);
  });

  it("joins a live tail 30 s after the last of a 3-day, 500-point history", () => {
    const series = buildPnlSeries(evenHistory(NOW, 3 * DAY_MS), 10_500, NOW + 30_000, null);
    expect(series[series.length - 2]).toEqual({ t: NOW, v: 10_499 });
    expect(series[series.length - 1]).toEqual({ t: NOW + 30_000, v: 10_500 });
  });
});

describe("purity", () => {
  it("never mutates its input and returns an equal series for the same input", () => {
    const input = Object.freeze(
      [snap(NOW, 3), snap(NOW - 2 * DAY_MS, 1), snap(NOW - DAY_MS, 2)].map((s) => Object.freeze(s)),
    );
    const before = JSON.stringify(input);

    const first = buildPnlSeries(input, 10_500, NOW + 30_000, NOW - 60_000);
    const second = buildPnlSeries(input, 10_500, NOW + 30_000, NOW - 60_000);

    expect(JSON.stringify(input)).toBe(before);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
  });
});

describe("isolatedPoints", () => {
  const a: PnlPoint = { t: NOW, v: 1 };
  const b: PnlPoint = { t: NOW + 2 * HOUR, v: 2 };
  const c: PnlPoint = { t: NOW + 4 * HOUR, v: 3 };
  const gap = (t: number): PnlPoint => ({ t, v: null });

  it("returns every point with a break or nothing on both sides, leaving out a live tail", () => {
    const series = [a, gap(NOW + HOUR), b, gap(NOW + 3 * HOUR), c];
    expect(isolatedPoints(series, true)).toEqual([a, b]);
    expect(isolatedPoints(series, false)).toEqual([a, b, c]);
  });

  it("returns nothing for connected points or an empty series", () => {
    expect(isolatedPoints([a, b], false)).toEqual([]);
    expect(isolatedPoints([a, b], true)).toEqual([]);
    expect(isolatedPoints([], false)).toEqual([]);
  });

  it("returns a lone point when there is no live tail", () => {
    expect(isolatedPoints([a], false)).toEqual([a]);
  });
});
