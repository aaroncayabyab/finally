// frontend/hooks/useThrottledValue.ts
// Leading-edge throttle for live chart data (RESEARCH Pitfall 12): the first value shows at once,
// then the shown value changes at most once per `ms`, always to the newest value. `ms <= 0`
// passes every value straight through. State is set only inside the timer callback and refs are
// touched only in effects and callbacks (React Compiler lint rules, RESEARCH Pitfall 1).
"use client";

import { useEffect, useRef, useState } from "react";

export function useThrottledValue<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  /** Mirrors `shown` so the effect can compare without depending on it. */
  const shownRef = useRef(value);
  /** When `shown` went on screen; null while unthrottled (before the first throttled effect). */
  const shownAt = useRef<number | null>(null);

  useEffect(() => {
    if (ms <= 0) {
      shownAt.current = null;
      return;
    }
    const now = Date.now();
    if (Object.is(shownRef.current, value)) {
      // Already on screen (the mount, or a change that came back before its deadline).
      if (shownAt.current === null) shownAt.current = now;
      return;
    }
    // Due at the end of the current interval, or at once when nothing throttled is on screen
    // (the interval was 0 until now).
    const due = shownAt.current === null ? now : shownAt.current + ms;
    const timer = setTimeout(
      () => {
        shownRef.current = value;
        shownAt.current = Date.now();
        setShown(value);
      },
      Math.max(0, due - now),
    );
    // At most one pending timer: every new value or unmount cancels the previous one (T-02-28).
    return () => clearTimeout(timer);
  }, [value, ms]);

  return ms <= 0 ? value : shown;
}
