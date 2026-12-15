// frontend/lib/market/sparkPath.test.ts
// Sparkline geometry: time on x, value on y with a stroke inset, safe for flat and
// single-timestamp series (02-UI-SPEC "Charts", Sparkline row).
import { describe, expect, it } from "vitest";

import { sparkPath, sparkSign } from "./sparkPath";
import type { Point } from "./series";

/** The [x, y] pairs of an "M x,y L x,y ..." path. */
function coords(d: string | null): [number, number][] {
  if (d === null) throw new Error("expected a path");
  return d
    .trim()
    .split(/\s*[ML]\s*/)
    .filter(Boolean)
    .map((pair) => pair.split(",").map(Number) as [number, number]);
}

describe("sparkPath", () => {
  it("is null for no points, an empty series or one point", () => {
    expect(sparkPath(undefined, 72, 24)).toBeNull();
    expect(sparkPath([], 72, 24)).toBeNull();
    expect(sparkPath([{ t: 0, v: 1 }], 72, 24)).toBeNull();
  });

  it("spans the full width and puts the higher value nearer the top", () => {
    const d = sparkPath(
      [
        { t: 0, v: 1 },
        { t: 1000, v: 2 },
      ],
      72,
      24,
    );
    expect(d?.startsWith("M")).toBe(true);
    const [first, last] = coords(d);
    expect(first[0]).toBe(0);
    expect(last[0]).toBe(72);
    expect(last[1]).toBeLessThan(first[1]);
    // The 1.5 px inset keeps the stroke inside the box.
    expect(last[1]).toBeCloseTo(1.5);
    expect(first[1]).toBeCloseTo(22.5);
  });

  it("places points by time, not by index", () => {
    const pts = coords(
      sparkPath(
        [
          { t: 0, v: 1 },
          { t: 100, v: 3 },
          { t: 1000, v: 2 },
        ],
        72,
        24,
      ),
    );
    expect(pts[1][0]).toBeCloseTo(7.2);
  });

  it("draws a flat series on the midline without NaN", () => {
    const d = sparkPath(
      [
        { t: 0, v: 5 },
        { t: 500, v: 5 },
        { t: 1000, v: 5 },
      ],
      72,
      24,
    );
    expect(d).not.toMatch(/NaN|Infinity/);
    for (const [, y] of coords(d)) expect(y).toBe(12);
  });

  it("spreads points evenly by index when they share one timestamp", () => {
    const d = sparkPath(
      [
        { t: 7, v: 1 },
        { t: 7, v: 2 },
        { t: 7, v: 3 },
      ],
      72,
      24,
    );
    expect(d).not.toMatch(/NaN|Infinity/);
    expect(coords(d).map(([x]) => x)).toEqual([0, 36, 72]);
  });

  it("rounds coordinates to 2 decimals", () => {
    const d = sparkPath(
      [
        { t: 0, v: 1 },
        { t: 3, v: 2 },
        { t: 7, v: 1.3333 },
      ],
      72,
      24,
    );
    for (const [x, y] of coords(d)) {
      expect(Math.round(x * 100) / 100).toBe(x);
      expect(Math.round(y * 100) / 100).toBe(y);
    }
  });
});

describe("sparkSign", () => {
  const s = (...vs: number[]): Point[] => vs.map((v, i) => ({ t: i * 500, v }));

  it("is up when the last point is strictly greater than the first", () => {
    expect(sparkSign(s(1, 0.5, 1.01))).toBe("up");
  });

  it("is down when the last point is strictly less than the first", () => {
    expect(sparkSign(s(1, 2, 0.99))).toBe("down");
  });

  it("is flat when first and last are equal", () => {
    expect(sparkSign(s(1, 3, 1))).toBe("flat");
  });

  it("is flat with fewer than 2 points", () => {
    expect(sparkSign(undefined)).toBe("flat");
    expect(sparkSign([])).toBe("flat");
    expect(sparkSign(s(4))).toBe("flat");
  });
});
