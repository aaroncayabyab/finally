// frontend/hooks/useThrottledValue.test.tsx
// The chart throttle: first value at once, then at most one on-screen change per interval, always
// settling on the newest value; interval 0 passes everything through; no timer outlives the hook.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useThrottledValue } from "@/hooks/useThrottledValue";

function renderThrottled<T>(initial: T, ms: number) {
  return renderHook(({ value }: { value: T }) => useThrottledValue(value, ms), {
    initialProps: { value: initial },
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useThrottledValue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the first value at once", () => {
    const { result } = renderThrottled("first", 1000);
    expect(result.current).toBe("first");
  });

  it("surfaces the newest of the changes at 0, 300 and 600 ms at 1000 ms", () => {
    const { result, rerender } = renderThrottled("first", 1000);

    rerender({ value: "t0" });
    advance(300);
    rerender({ value: "t300" });
    advance(300);
    rerender({ value: "t600" });

    advance(399); // 999 ms: still inside the interval
    expect(result.current).toBe("first");

    advance(1); // 1000 ms
    expect(result.current).toBe("t600");
  });

  it("changes on screen at most once per interval after the first update", () => {
    const { result, rerender } = renderThrottled(1, 1000);

    rerender({ value: 2 });
    advance(1000);
    expect(result.current).toBe(2);

    rerender({ value: 3 });
    advance(999);
    expect(result.current).toBe(2);
    advance(1);
    expect(result.current).toBe(3);
  });

  it("shows a change after a quiet spell on the next tick, not a full interval later", () => {
    const { result, rerender } = renderThrottled("a", 1000);

    advance(5000);
    rerender({ value: "b" });
    advance(0);
    expect(result.current).toBe("b");
  });

  it("passes every value through with an interval of 0", () => {
    const { result, rerender } = renderThrottled(1, 0);

    rerender({ value: 2 });
    expect(result.current).toBe(2);
    rerender({ value: 3 });
    expect(result.current).toBe(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its pending timer on unmount", () => {
    const { rerender, unmount } = renderThrottled(1, 1000);

    rerender({ value: 2 });
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
