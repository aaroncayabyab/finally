// frontend/hooks/useElementSize.ts
// The rendered size of an element, fed by a ResizeObserver, so charts that need numeric
// dimensions (the treemap) lay out at their real size (RESEARCH assumption A4). State is set only
// in the observer callback; the observer is disconnected when the element detaches (T-02-31).
"use client";

import { useCallback, useState, type RefCallback } from "react";

export type ElementSize = { width: number; height: number };

const ZERO: ElementSize = { width: 0, height: 0 };

/** A ref callback to attach, and the attached element's content-box size in whole pixels. */
export function useElementSize<E extends HTMLElement>(): [RefCallback<E>, ElementSize] {
  const [size, setSize] = useState<ElementSize>(ZERO);
  const ref = useCallback<RefCallback<E>>((element) => {
    if (element === null) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect;
      if (!rect) return;
      const width = Math.floor(rect.width);
      const height = Math.floor(rect.height);
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}
