// frontend/lib/ui/highlightStore.ts
// The per-ticker accent glow (03-UI-SPEC "AI did this highlight", CHATUI-05). The chat store
// lights the tickers of executed actions with source "ai"; the watchlist's manual add and
// duplicate notice use source "user". One mechanism, so the two cannot fight over a row.
// Each entry records `until`, so a surface that mounts mid-glow shows only the remaining part.
// Timers live in this module, not in React, one per ticker, cleared on every replacement and on
// reset so a burst cannot leak them (T-03-15). Tickers are used only as object keys.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

/** Matches --motion-highlight in globals.css. */
export const HIGHLIGHT_MS = 1500;

export type HighlightSource = "ai" | "user";

/** `seq` changes on every request (so a repeat restarts the glow); `until` is when it ends. */
export type HighlightEntry = { seq: number; until: number; source: HighlightSource };

export type HighlightState = { entries: Record<string, HighlightEntry> };

export const highlightStore = createStore<HighlightState>()(() => ({ entries: {} }));

let nextSeq = 1;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(ticker: string): void {
  const timer = timers.get(ticker);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(ticker);
  }
}

/**
 * Glow each unique ticker for HIGHLIGHT_MS, in one store update. A ticker already glowing
 * gets a new seq and a fresh full duration, and the latest source wins.
 */
export function highlightTickers(tickers: Iterable<string>, source: HighlightSource): void {
  const unique = new Set(tickers);
  if (unique.size === 0) return;
  const until = Date.now() + HIGHLIGHT_MS;
  const entries = { ...highlightStore.getState().entries };
  for (const ticker of unique) {
    const seq = nextSeq++;
    entries[ticker] = { seq, until, source };
    clearTimer(ticker);
    timers.set(
      ticker,
      setTimeout(() => endHighlight(ticker, seq), HIGHLIGHT_MS),
    );
  }
  highlightStore.setState({ entries });
}

/** End one glow early (its animation finished). A stale `seq` from an earlier glow is ignored. */
export function endHighlight(ticker: string, seq: number): void {
  const { entries } = highlightStore.getState();
  if (entries[ticker]?.seq !== seq) return;
  clearTimer(ticker);
  const rest = { ...entries };
  delete rest[ticker];
  highlightStore.setState({ entries: rest });
}

/** One ticker's active glow; a glow on another ticker does not re-render the caller. */
export function useHighlight(ticker: string): HighlightEntry | undefined {
  return useStore(highlightStore, (s) => s.entries[ticker]);
}

export function _resetHighlightsForTests(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  nextSeq = 1;
  highlightStore.setState({ entries: {} });
}
