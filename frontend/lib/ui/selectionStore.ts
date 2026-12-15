// frontend/lib/ui/selectionStore.ts
// The one selected ticker shared by the watchlist, positions table, heatmap, main chart and
// trade bar (MKT-04). `selectSeq` counts explicit user selections only: the trade bar prefills
// when it changes, so a default or post-removal selection never fills the trade bar.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

export type SelectionState = { selected: string | null; selectSeq: number };

const initialState: SelectionState = { selected: null, selectSeq: 0 };

export const selectionStore = createStore<SelectionState>()(() => initialState);

/** An explicit user selection (row, tile or position click). Always bumps selectSeq. */
export function selectTicker(ticker: string): void {
  selectionStore.setState((s) => ({ selected: ticker, selectSeq: s.selectSeq + 1 }));
}

/**
 * Keep the selection while it is still watched or held; otherwise pick the first watchlist
 * ticker, else the first position, else nothing. Writes only on change; never bumps selectSeq.
 */
export function reconcileSelection(
  watchlist: readonly string[],
  positions: readonly string[],
): void {
  const { selected } = selectionStore.getState();
  if (selected !== null && (watchlist.includes(selected) || positions.includes(selected))) return;
  const next = watchlist[0] ?? positions[0] ?? null;
  if (next !== selected) selectionStore.setState({ selected: next });
}

/** A programmatic move (after removing the selected row). Never bumps selectSeq. */
export function moveSelection(ticker: string | null): void {
  if (selectionStore.getState().selected !== ticker) selectionStore.setState({ selected: ticker });
}

/**
 * The selection after removing `removed` from `order` (the watchlist in server order): unchanged
 * when another row was removed; otherwise the row that took its place, else the new first row,
 * else the first position, else null.
 */
export function selectionAfterRemoval(
  order: readonly string[],
  removed: string,
  selected: string | null,
  positions: readonly string[],
): string | null {
  if (selected !== removed) return selected;
  const index = order.indexOf(removed);
  const remaining = order.filter((t) => t !== removed);
  return remaining[Math.max(index, 0)] ?? remaining[0] ?? positions[0] ?? null;
}

export function useSelected(): string | null {
  return useStore(selectionStore, (s) => s.selected);
}

export function useSelectSeq(): number {
  return useStore(selectionStore, (s) => s.selectSeq);
}

export function _resetSelectionForTests(): void {
  selectionStore.setState(selectionStore.getInitialState(), true);
}
