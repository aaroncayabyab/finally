// frontend/hooks/useGlow.ts
// The glow mechanics shared by the watchlist row, position row and heatmap tile (03-UI-SPEC "AI
// did this highlight"). Each surface reads its ticker's entry from the highlight store and shows
// it only for the sources it accepts. A new `seq` restarts the animation (remove, reflow, add);
// a surface that mounts mid-glow gets a negative animation-delay, so it shows only the remaining
// part and ends on time; the surface's own animationend ends the glow early through
// endHighlight, which ignores a stale seq. Date.now() is read only inside the layout effect,
// never during render (React Compiler purity).
"use client";

import { useLayoutEffect, type RefObject } from "react";

import {
  endHighlight,
  HIGHLIGHT_MS,
  type HighlightEntry,
  type HighlightSource,
  useHighlight,
} from "@/lib/ui/highlightStore";

/** Below this, a glow counts as just started and runs from its first frame. */
const MID_GLOW_THRESHOLD_MS = 50;

export type UseGlowOptions = {
  ref: RefObject<Element | null>;
  ticker: string;
  /** The animation utility, e.g. "highlight-accent". */
  className: string;
  /** Which sources this surface shows. */
  sources: readonly HighlightSource[];
  /**
   * The elements that animate, from the ref node (default: the node itself). Pass a stable,
   * module-level function: a new function on every render restarts the glow.
   */
  targets?: (node: Element) => Element[];
};

type Styled = Element & ElementCSSInlineStyle;

function resolveTargets(node: Element, targets: UseGlowOptions["targets"]): Styled[] {
  const elements = targets ? targets(node) : [node];
  return elements.filter((el): el is Styled => "style" in el);
}

/**
 * Drive the glow class on the surface's targets. Returns the active entry this surface shows,
 * else undefined; render `data-highlight={active?.source}` from it and include the class in the
 * targets' JSX while active, so a re-render that rewrites className keeps the glow.
 */
export function useGlow({
  ref,
  ticker,
  className,
  sources,
  targets,
}: UseGlowOptions): HighlightEntry | undefined {
  const entry = useHighlight(ticker);
  const active = entry !== undefined && sources.includes(entry.source) ? entry : undefined;
  const seq = active?.seq;
  const until = active?.until;

  // Start, restart or stop the animation whenever the glow changes.
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const elements = resolveTargets(node, targets);
    for (const el of elements) el.classList.remove(className);
    if (until === undefined) {
      for (const el of elements) el.style.animationDelay = "";
      return;
    }
    const elapsed = Date.now() - (until - HIGHLIGHT_MS);
    const delay = elapsed > MID_GLOW_THRESHOLD_MS ? `-${Math.round(elapsed)}ms` : "";
    for (const el of elements) el.style.animationDelay = delay;
    // Reflow so the browser sees the class removed before it is added again. SVG elements have
    // no offsetWidth, so use getBoundingClientRect on every surface.
    void node.getBoundingClientRect();
    for (const el of elements) el.classList.add(className);
  }, [ref, className, targets, seq, until]);

  // The glow ends with its own animation. Animations inside the surface (a price flash) bubble
  // here and are ignored because their target is neither the node nor a glow target.
  useLayoutEffect(() => {
    const node = ref.current;
    if (node === null || seq === undefined) return;
    const end = (e: Event) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target === node || resolveTargets(node, targets).includes(target as Styled)) {
        endHighlight(ticker, seq);
      }
    };
    node.addEventListener("animationend", end);
    return () => node.removeEventListener("animationend", end);
  }, [ref, ticker, targets, seq]);

  return active;
}
