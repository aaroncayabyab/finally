// frontend/lib/portfolio/pnlSeries.test.ts
// The P&L chart series (PFUI-02): stored snapshots oldest first on a true time axis, the live
// total as one trailing point that is always last, and a null between two points only when their
// gap is more than three times the spacing expected at the older point's age (the backend cleanup
// tier, or the history downsample step), and never below a 5-minute floor, so the line breaks
// across real outages but not across thinned or downsampled history.
import { describe, expect, it } from "vitest";

import type { Snapshot } from "@/lib/api/types";

import { BREAK_FLOOR_MS, buildPnlSeries } from "./pnlSeries";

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
const DAY = 86_400_000;

/** `count` snapshots spread evenly by time over `span`, the newest at `now`, valued 10_000 + k. */
function evenHistory(now: number, span: number, count = 500): Snapshot[] {
  return Array.from({ length: count }, (_, k) =>
    snap(now - span + (span * k) / (count - 1), 10_000 + k),
  );
}

describe("long histories", () => {
  it("draws a 3-day, 500-point history with a live tail as one unbroken line", () => {
    const series = buildPnlSeries(evenHistory(NOW, 3 * DAY), 10_500, NOW + 30_000, null);
    expect(series).toHaveLength(501);
    expect(series.filter((p) => p.v === null)).toHaveLength(0);
  });
});
