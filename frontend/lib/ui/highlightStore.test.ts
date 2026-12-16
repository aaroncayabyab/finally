// frontend/lib/ui/highlightStore.test.ts
// The per-ticker glow store (03-UI-SPEC "AI did this highlight", CHATUI-05): one entry per
// unique ticker, a fresh 1,500 ms on every request, stale end events ignored, no leaked timers.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  _resetHighlightsForTests,
  endHighlight,
  HIGHLIGHT_MS,
  highlightStore,
  highlightTickers,
  useHighlight,
} from "./highlightStore";

const entries = () => highlightStore.getState().entries;

describe("highlightStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _resetHighlightsForTests();
  });

  afterEach(() => {
    _resetHighlightsForTests();
    vi.useRealTimers();
  });

  it("matches the --motion-highlight token", () => {
    expect(HIGHLIGHT_MS).toBe(1500);
  });

  it("sets one entry per unique ticker in a single store update", () => {
    const listener = vi.fn();
    const unsubscribe = highlightStore.subscribe(listener);
    const now = Date.now();
    highlightTickers(["AAPL", "MSFT", "AAPL"], "ai");
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(Object.keys(entries()).sort()).toEqual(["AAPL", "MSFT"]);
    expect(entries().AAPL).toMatchObject({ until: now + 1500, source: "ai" });
    expect(entries().MSFT).toMatchObject({ until: now + 1500, source: "ai" });
  });

  it("does nothing for an empty request", () => {
    const listener = vi.fn();
    const unsubscribe = highlightStore.subscribe(listener);
    highlightTickers([], "ai");
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
    expect(entries()).toEqual({});
  });

  it("removes the entry after 1500 ms", () => {
    highlightTickers(["AAPL"], "user");
    vi.advanceTimersByTime(1499);
    expect(entries().AAPL).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(entries().AAPL).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives a repeat request a higher seq and a fresh 1500 ms", () => {
    highlightTickers(["AAPL"], "ai");
    const first = entries().AAPL;
    vi.advanceTimersByTime(1000);
    highlightTickers(["AAPL"], "ai");
    const second = entries().AAPL;
    expect(second.seq).toBeGreaterThan(first.seq);
    expect(second.until).toBe(first.until + 1000);
    // The first timer was replaced: at 1500 ms from the first call the glow is still on.
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(500);
    expect(entries().AAPL).toBe(second);
    vi.advanceTimersByTime(1000);
    expect(entries().AAPL).toBeUndefined();
  });

  it("ignores an end with an older seq and keeps the newer entry", () => {
    highlightTickers(["AAPL"], "ai");
    const stale = entries().AAPL.seq;
    highlightTickers(["AAPL"], "ai");
    const current = entries().AAPL;
    endHighlight("AAPL", stale);
    expect(entries().AAPL).toBe(current);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("removes the entry and clears its timer on an end with the current seq", () => {
    highlightTickers(["AAPL", "MSFT"], "ai");
    endHighlight("AAPL", entries().AAPL.seq);
    expect(entries().AAPL).toBeUndefined();
    expect(entries().MSFT).toBeDefined();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("ignores an end for a ticker with no entry", () => {
    const listener = vi.fn();
    const unsubscribe = highlightStore.subscribe(listener);
    endHighlight("ZZZZ", 1);
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
  });

  it("clears entries and timers on reset", () => {
    highlightTickers(["AAPL", "MSFT"], "ai");
    _resetHighlightsForTests();
    expect(entries()).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });

  it("exposes one ticker's entry through useHighlight", () => {
    const { result } = renderHook(() => useHighlight("AAPL"));
    expect(result.current).toBeUndefined();
    act(() => highlightTickers(["AAPL"], "ai"));
    expect(result.current).toMatchObject({ source: "ai" });
    act(() => {
      vi.advanceTimersByTime(HIGHLIGHT_MS);
    });
    expect(result.current).toBeUndefined();
  });

  it("does not re-render a ticker's subscriber when another ticker glows", () => {
    let renders = 0;
    renderHook(() => {
      renders += 1;
      return useHighlight("AAPL");
    });
    const before = renders;
    act(() => highlightTickers(["MSFT"], "ai"));
    expect(renders).toBe(before);
  });
});
