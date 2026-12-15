// frontend/lib/market/marketStore.test.ts
// UI-03: one store update per SSE event, structural sharing, capped series, baseline epoch.
import { beforeEach, describe, expect, it, vi } from "vitest";

import { applyEvent, marketStore, setStatus } from "./marketStore";
import { SERIES_CAPACITY } from "./series";

const T0 = "2026-12-15T15:30:00.000Z";
const T1 = "2026-12-15T15:30:00.500Z";
const T2 = "2026-12-15T15:30:01.000Z";

function row(ticker: string, price: number, timestamp: string) {
  return {
    ticker,
    price,
    previous_price: price - 0.01,
    reference_price: 100,
    direction: "up",
    timestamp,
  };
}

/** Count marketStore writes made while `fn` runs. */
function countUpdates(fn: () => void): number {
  const listener = vi.fn();
  const unsubscribe = marketStore.subscribe(listener);
  fn();
  unsubscribe();
  return listener.mock.calls.length;
}

describe("applyEvent", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
  });

  it("writes the store exactly once per event", () => {
    expect(
      countUpdates(() => applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T0), row("NVDA", 500, T0)])),
    ).toBe(1);
    expect(countUpdates(() => applyEvent([row("AAPL", 191, T1), row("MSFT", 411, T1)]))).toBe(1);
  });

  it("writes nothing for an event identical to the current state", () => {
    applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T0)]);
    const before = marketStore.getState();
    expect(countUpdates(() => applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T0)]))).toBe(0);
    expect(marketStore.getState()).toBe(before);
  });

  it("keeps the row object and series array of an unchanged ticker", () => {
    applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T0)]);
    const before = marketStore.getState();
    applyEvent([row("AAPL", 190, T0), row("MSFT", 411, T1)]);
    const after = marketStore.getState();
    expect(after.prices.AAPL).toBe(before.prices.AAPL);
    expect(after.series.AAPL).toBe(before.series.AAPL);
  });

  it("gives a changed ticker a new row object and exactly one appended point", () => {
    applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T0)]);
    const before = marketStore.getState();
    applyEvent([row("AAPL", 190, T0), row("MSFT", 411, T1)]);
    const after = marketStore.getState();
    expect(after.prices.MSFT).not.toBe(before.prices.MSFT);
    expect(after.prices.MSFT.price).toBe(411);
    expect(after.series.MSFT).toHaveLength(2);
    expect(after.series.MSFT.at(-1)).toEqual({ t: Date.parse(T1), v: 411 });
  });

  it("appends no point when only the price changed under the same timestamp", () => {
    applyEvent([row("AAPL", 190, T0)]);
    applyEvent([row("AAPL", 190.5, T0)]);
    const s = marketStore.getState();
    expect(s.prices.AAPL.price).toBe(190.5);
    expect(s.series.AAPL).toHaveLength(1);
  });

  it("caps each series at SERIES_CAPACITY points", () => {
    const base = Date.parse(T0);
    for (let i = 0; i <= SERIES_CAPACITY; i += 1) {
      applyEvent([row("AAPL", 100 + i, new Date(base + i * 500).toISOString())]);
    }
    const series = marketStore.getState().series.AAPL;
    expect(series).toHaveLength(SERIES_CAPACITY);
    expect(series[0].v).toBe(101); // the first point (100) was dropped
    expect(series.at(-1)?.v).toBe(100 + SERIES_CAPACITY);
  });

  it("removes a ticker that is absent from the event", () => {
    applyEvent([row("AAPL", 190, T0), row("PYPL", 60, T0)]);
    applyEvent([row("AAPL", 190, T0)]);
    const s = marketStore.getState();
    expect(Object.keys(s.prices)).toEqual(["AAPL"]);
    expect(s.series.PYPL).toBeUndefined();
  });

  it("drops invalid rows and still applies the valid ones", () => {
    const rows = [
      row("AAPL", 190, T0),
      { ...row("BAD1", 1, T0), ticker: 42 },
      { ...row("BAD2", 1, T0), ticker: undefined },
      row("BAD3", Number.NaN, T0),
      row("BAD4", Number.POSITIVE_INFINITY, T0),
      { ...row("BAD5", 1, T0), price: "190" },
      row("BAD6", 1, "not a timestamp"),
      null,
      "AAPL",
      row("MSFT", 410, T0),
    ];
    expect(() => applyEvent(rows)).not.toThrow();
    expect(Object.keys(marketStore.getState().prices).sort()).toEqual(["AAPL", "MSFT"]);
  });

  it("increments epoch in the same update that sets a baseline's prices", () => {
    applyEvent([row("AAPL", 190, T0)]);
    const states: { epoch: number; price: number | undefined }[] = [];
    const unsubscribe = marketStore.subscribe((s) =>
      states.push({ epoch: s.epoch, price: s.prices.AAPL?.price }),
    );
    applyEvent([row("AAPL", 195, T1)], { baseline: true });
    unsubscribe();
    expect(states).toEqual([{ epoch: 1, price: 195 }]);
  });

  it("increments epoch for a baseline even when no price changed", () => {
    applyEvent([row("AAPL", 190, T0)]);
    const before = marketStore.getState();
    expect(countUpdates(() => applyEvent([row("AAPL", 190, T0)], { baseline: true }))).toBe(1);
    const after = marketStore.getState();
    expect(after.epoch).toBe(before.epoch + 1);
    expect(after.prices).toBe(before.prices);
  });

  it("does not change epoch for a non-baseline event", () => {
    applyEvent([row("AAPL", 190, T0)]);
    applyEvent([row("AAPL", 191, T1)]);
    expect(marketStore.getState().epoch).toBe(0);
  });

  it("sets firstTickAt once and moves lastTickAt to the newest timestamp of the latest event", () => {
    applyEvent([row("AAPL", 190, T0), row("MSFT", 410, T1)]);
    let s = marketStore.getState();
    expect(s.firstTickAt).toBe(Date.parse(T1));
    expect(s.lastTickAt).toBe(Date.parse(T1));
    applyEvent([row("AAPL", 191, T2), row("MSFT", 410, T1)]);
    s = marketStore.getState();
    expect(s.firstTickAt).toBe(Date.parse(T1));
    expect(s.lastTickAt).toBe(Date.parse(T2));
  });
});

describe("received", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
  });

  it("is false initially and set by an empty baseline, which leaves firstTickAt null", () => {
    expect(marketStore.getState().received).toBe(false);
    applyEvent([], { baseline: true });
    const s = marketStore.getState();
    expect(s.received).toBe(true);
    expect(s.firstTickAt).toBeNull();
    expect(s.epoch).toBe(1);
  });

  it("is set by an empty non-baseline first event; a later valid row sets firstTickAt", () => {
    applyEvent([]);
    expect(marketStore.getState().received).toBe(true);
    expect(marketStore.getState().firstTickAt).toBeNull();
    applyEvent([row("AAPL", 190, T1)]);
    expect(marketStore.getState().firstTickAt).toBe(Date.parse(T1));
  });

  it("is never reset by a reconnect or a later baseline", () => {
    applyEvent([row("AAPL", 190, T0)], { baseline: true });
    setStatus("reconnecting");
    expect(marketStore.getState().received).toBe(true);
    applyEvent([row("AAPL", 191, T1)], { baseline: true });
    expect(marketStore.getState().received).toBe(true);
  });
});
