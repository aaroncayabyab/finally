// frontend/lib/market/series.test.ts
import { describe, expect, it } from "vitest";

import { appendCapped, type Point, SERIES_CAPACITY } from "./series";

const points = (n: number): Point[] => Array.from({ length: n }, (_, i) => ({ t: i, v: i }));

describe("appendCapped", () => {
  it("caps a series at 600 points", () => {
    expect(SERIES_CAPACITY).toBe(600);
  });

  it("starts a new series from undefined", () => {
    expect(appendCapped(undefined, { t: 1, v: 10 })).toEqual([{ t: 1, v: 10 }]);
  });

  it("keeps all 600 points when the 600th is appended", () => {
    const next = appendCapped(points(599), { t: 599, v: 599 });
    expect(next).toHaveLength(600);
    expect(next[0]).toEqual({ t: 0, v: 0 });
    expect(next[599]).toEqual({ t: 599, v: 599 });
  });

  it("drops the oldest point when a 601st is appended", () => {
    const next = appendCapped(points(600), { t: 600, v: 600 });
    expect(next).toHaveLength(600);
    expect(next[0]).toEqual({ t: 1, v: 1 });
    expect(next.at(-1)).toEqual({ t: 600, v: 600 });
  });

  it("returns a new array and never mutates its input", () => {
    const input = points(600);
    const snapshot = input.map((p) => ({ ...p }));
    const next = appendCapped(input, { t: 600, v: 600 });
    expect(next).not.toBe(input);
    expect(input).toEqual(snapshot);
    expect(input).toHaveLength(600);
  });

  it("honours a custom capacity", () => {
    expect(appendCapped(points(3), { t: 3, v: 3 }, 3)).toEqual([
      { t: 1, v: 1 },
      { t: 2, v: 2 },
      { t: 3, v: 3 },
    ]);
  });
});
