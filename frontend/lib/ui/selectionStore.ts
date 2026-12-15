// frontend/lib/ui/selectionStore.ts
// Skeleton for the RED step: contract names with no behavior yet.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

export type SelectionState = { selected: string | null; selectSeq: number };

export const selectionStore = createStore<SelectionState>()(() => ({ selected: null, selectSeq: 0 }));

export function selectTicker(ticker: string): void {
  void ticker;
}

export function reconcileSelection(watchlist: readonly string[], positions: readonly string[]): void {
  void watchlist;
  void positions;
}

export function moveSelection(ticker: string | null): void {
  void ticker;
}

export function selectionAfterRemoval(
  order: readonly string[],
  removed: string,
  selected: string | null,
  positions: readonly string[],
): string | null {
  void order;
  void removed;
  void positions;
  return selected === null ? "" : null;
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
