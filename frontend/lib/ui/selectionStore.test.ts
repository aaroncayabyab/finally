// frontend/lib/ui/selectionStore.test.ts
// One selected ticker at a time, with deterministic default and removal rules (MKT-04).
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import {
  _resetSelectionForTests,
  moveSelection,
  reconcileSelection,
  selectionAfterRemoval,
  selectionStore,
  selectTicker,
  useSelected,
  useSelectSeq,
} from "./selectionStore";

const state = () => selectionStore.getState();

describe("selectionStore", () => {
  beforeEach(() => _resetSelectionForTests());

  it("starts with nothing selected", () => {
    expect(state()).toEqual({ selected: null, selectSeq: 0 });
  });

  it("holds exactly one selection: the latest explicit choice", () => {
    selectTicker("AAPL");
    selectTicker("MSFT");
    expect(state().selected).toBe("MSFT");
    expect(state().selectSeq).toBe(2);
  });

  it("bumps selectSeq when the same ticker is selected again", () => {
    selectTicker("AAPL");
    selectTicker("AAPL");
    expect(state()).toEqual({ selected: "AAPL", selectSeq: 2 });
  });

  describe("reconcileSelection", () => {
    it("defaults to the first watchlist ticker", () => {
      reconcileSelection(["NVDA", "AAPL"], []);
      expect(state()).toEqual({ selected: "NVDA", selectSeq: 0 });
    });

    it("keeps a selection that is still listed", () => {
      selectTicker("AAPL");
      reconcileSelection(["NVDA", "AAPL"], []);
      expect(state()).toEqual({ selected: "AAPL", selectSeq: 1 });
    });

    it("keeps a selection that is only held, not watched", () => {
      selectTicker("TSLA");
      reconcileSelection(["NVDA"], ["TSLA"]);
      expect(state().selected).toBe("TSLA");
    });

    it("falls back to the first position when the watchlist is empty", () => {
      reconcileSelection([], ["TSLA", "AAPL"]);
      expect(state().selected).toBe("TSLA");
    });

    it("selects nothing when both lists are empty", () => {
      selectTicker("AAPL");
      reconcileSelection([], []);
      expect(state()).toEqual({ selected: null, selectSeq: 1 });
    });

    it("replaces a selection that disappeared without bumping selectSeq", () => {
      selectTicker("PYPL");
      reconcileSelection(["NVDA", "AAPL"], []);
      expect(state()).toEqual({ selected: "NVDA", selectSeq: 1 });
    });

    it("does not write state when nothing changes", () => {
      reconcileSelection(["NVDA"], []);
      const before = state();
      reconcileSelection(["NVDA", "AAPL"], []);
      expect(state()).toBe(before);
    });
  });

  it("moveSelection sets the ticker without bumping selectSeq", () => {
    selectTicker("B");
    moveSelection("C");
    expect(state()).toEqual({ selected: "C", selectSeq: 1 });
    moveSelection(null);
    expect(state()).toEqual({ selected: null, selectSeq: 1 });
  });

  describe("selectionAfterRemoval", () => {
    it("moves to the row that took the removed row's place", () => {
      expect(selectionAfterRemoval(["A", "B", "C"], "B", "B", [])).toBe("C");
    });

    it("moves to the new first row when the last row is removed", () => {
      expect(selectionAfterRemoval(["A", "B", "C"], "C", "C", [])).toBe("A");
    });

    it("keeps the selection when another row is removed", () => {
      expect(selectionAfterRemoval(["A", "B", "C"], "A", "C", [])).toBe("C");
    });

    it("falls back to the first position, else null, when the only row is removed", () => {
      expect(selectionAfterRemoval(["A"], "A", "A", ["TSLA"])).toBe("TSLA");
      expect(selectionAfterRemoval(["A"], "A", "A", [])).toBeNull();
    });
  });

  it("hooks follow the store", () => {
    const selected = renderHook(() => useSelected());
    const seq = renderHook(() => useSelectSeq());
    expect(selected.result.current).toBeNull();
    act(() => selectTicker("AAPL"));
    expect(selected.result.current).toBe("AAPL");
    expect(seq.result.current).toBe(1);
  });
});
