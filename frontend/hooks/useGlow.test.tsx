// frontend/hooks/useGlow.test.tsx
// The glow hook shared by the watchlist row, position row and heatmap tile (03-UI-SPEC "AI did
// this highlight"): accepted sources only, restart on a repeat request, the remaining glow for a
// mid-glow mount, and an end on the surface's own animationend.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGlow } from "@/hooks/useGlow";
import {
  _resetHighlightsForTests,
  endHighlight,
  highlightStore,
  highlightTickers,
  type HighlightSource,
} from "@/lib/ui/highlightStore";

const ALL: readonly HighlightSource[] = ["ai", "user"];
const AI: readonly HighlightSource[] = ["ai"];

/** Cells as targets, like the position row. Module level, so the function is stable. */
const cellsOf = (node: Element) => Array.from(node.children);

function Surface({
  sources = ALL,
  cells = false,
}: {
  sources?: readonly HighlightSource[];
  cells?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useGlow({
    ref,
    ticker: "AAPL",
    className: "glow",
    sources,
    targets: cells ? cellsOf : undefined,
  });
  return (
    <div ref={ref} data-testid="surface" data-highlight={active?.source}>
      <span data-testid="cell-a" />
      <span data-testid="cell-b" />
    </div>
  );
}

const surface = () => screen.getByTestId("surface");

describe("useGlow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _resetHighlightsForTests();
  });

  afterEach(() => {
    _resetHighlightsForTests();
    vi.useRealTimers();
  });

  it("adds the class and returns the entry for an accepted source", () => {
    render(<Surface />);
    expect(surface()).not.toHaveClass("glow");
    act(() => highlightTickers(["AAPL"], "user"));
    expect(surface()).toHaveClass("glow");
    expect(surface()).toHaveAttribute("data-highlight", "user");
    expect(surface().style.animationDelay).toBe("");
  });

  it("ignores a source the surface does not show", () => {
    render(<Surface sources={AI} />);
    act(() => highlightTickers(["AAPL"], "user"));
    expect(surface()).not.toHaveClass("glow");
    expect(surface()).not.toHaveAttribute("data-highlight");
  });

  it("ignores another ticker's glow", () => {
    render(<Surface />);
    act(() => highlightTickers(["MSFT"], "ai"));
    expect(surface()).not.toHaveClass("glow");
  });

  it("removes the class once the entry expires", () => {
    render(<Surface />);
    act(() => highlightTickers(["AAPL"], "ai"));
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(surface()).not.toHaveClass("glow");
    expect(surface()).not.toHaveAttribute("data-highlight");
  });

  it("restarts the animation when seq changes (remove, reflow, add)", () => {
    render(<Surface />);
    act(() => highlightTickers(["AAPL"], "ai"));
    const remove = vi.spyOn(surface().classList, "remove");
    const add = vi.spyOn(surface().classList, "add");
    act(() => {
      vi.advanceTimersByTime(700);
    });
    act(() => highlightTickers(["AAPL"], "ai"));
    expect(remove).toHaveBeenCalledWith("glow");
    expect(add).toHaveBeenCalledWith("glow");
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(add.mock.invocationCallOrder.at(-1)!);
    expect(surface()).toHaveClass("glow");
    // The restarted glow runs a full 1500 ms from the repeat request.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(surface()).toHaveClass("glow");
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(surface()).not.toHaveClass("glow");
  });

  it("shows only the remaining glow when it mounts mid-glow", () => {
    act(() => highlightTickers(["AAPL"], "ai"));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    render(<Surface />);
    expect(surface()).toHaveClass("glow");
    expect(surface().style.animationDelay).toBe("-600ms");
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(surface()).not.toHaveClass("glow");
    expect(surface().style.animationDelay).toBe("");
  });

  it("applies the class and delay to every target instead of the node", () => {
    act(() => highlightTickers(["AAPL"], "ai"));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    render(<Surface cells />);
    expect(surface()).not.toHaveClass("glow");
    for (const id of ["cell-a", "cell-b"]) {
      expect(screen.getByTestId(id)).toHaveClass("glow");
      expect(screen.getByTestId(id).style.animationDelay).toBe("-600ms");
    }
  });

  it("ends the glow on its own animationend with the current seq", () => {
    render(<Surface />);
    act(() => highlightTickers(["AAPL"], "ai"));
    fireEvent.animationEnd(surface());
    expect(highlightStore.getState().entries.AAPL).toBeUndefined();
    expect(surface()).not.toHaveClass("glow");
  });

  it("ignores an animationend from a descendant that is not a target", () => {
    render(<Surface />);
    act(() => highlightTickers(["AAPL"], "ai"));
    fireEvent.animationEnd(screen.getByTestId("cell-a"));
    expect(highlightStore.getState().entries.AAPL).toBeDefined();
    expect(surface()).toHaveClass("glow");
  });

  it("ends the glow on an animationend from a target", () => {
    render(<Surface cells />);
    act(() => highlightTickers(["AAPL"], "ai"));
    fireEvent.animationEnd(screen.getByTestId("cell-b"));
    expect(highlightStore.getState().entries.AAPL).toBeUndefined();
    expect(screen.getByTestId("cell-a")).not.toHaveClass("glow");
  });

  it("keeps a newer glow when an end for the earlier glow arrives", () => {
    render(<Surface />);
    act(() => highlightTickers(["AAPL"], "ai"));
    const stale = highlightStore.getState().entries.AAPL.seq;
    act(() => highlightTickers(["AAPL"], "ai"));
    act(() => endHighlight("AAPL", stale));
    expect(surface()).toHaveClass("glow");
    expect(surface()).toHaveAttribute("data-highlight", "ai");
  });
});
