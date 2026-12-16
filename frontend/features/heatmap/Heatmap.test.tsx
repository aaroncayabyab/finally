// frontend/features/heatmap/Heatmap.test.tsx
// The holdings map (PFUI-01): states, P&L-signed tiles, awaiting-price list, selection, legend
// and the "AI did this" overlay glow (CHATUI-05).
// jsdom has no layout, so a ResizeObserver stub reports the plot size and tests assert data
// attributes and text rather than geometry (RESEARCH Pitfall 9).
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import type { Portfolio, Position, PriceRow } from "@/lib/api/types";
import { marketStore } from "@/lib/market/marketStore";
import { heatLayoutStore } from "@/lib/portfolio/heatmap";
import { _resetHighlightsForTests, highlightTickers } from "@/lib/ui/highlightStore";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";

import { Heatmap } from "./Heatmap";

class SizedResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    const entry = { target, contentRect: { width: 600, height: 240 } } as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

function position(ticker: string, quantity: number, avg: number): Position {
  return {
    ticker,
    quantity,
    avg_cost: avg,
    current_price: null,
    market_value: null,
    unrealized_pnl: null,
    unrealized_pnl_percent: null,
  };
}

function row(ticker: string, price: number): PriceRow {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp: "2026-12-15T12:00:00Z",
  };
}

function seed(positions: Position[], prices: Record<string, number>): void {
  const portfolio: Portfolio = {
    cash_balance: 5000,
    total_value: null,
    unrealized_pnl: null,
    positions,
  };
  const rows: Record<string, PriceRow> = {};
  for (const [t, p] of Object.entries(prices)) rows[t] = row(t, p);
  marketStore.setState({ prices: rows });
  accountStore.setState({ portfolio: { data: portfolio, status: "ready", error: null } });
}

/** AAPL +1.3%, TSLA -6%, MSFT exactly 0%. */
function seedThree(): void {
  seed(
    [position("AAPL", 10, 100), position("TSLA", 2, 250), position("MSFT", 1, 400)],
    { AAPL: 101.3, TSLA: 235, MSFT: 400 },
  );
}

describe("Heatmap", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", SizedResizeObserver);
    _resetAccountForTests();
    _resetSelectionForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    heatLayoutStore.setState(heatLayoutStore.getInitialState(), true);
    _resetHighlightsForTests();
  });

  afterEach(() => {
    _resetHighlightsForTests();
  });

  it("shows one full-plot skeleton until the portfolio first loads", () => {
    render(<Heatmap />);
    const panel = screen.getByTestId("heatmap");
    expect(within(panel).getByText("Holdings map")).toBeInTheDocument();
    expect(panel.querySelector("[data-skeleton]")).not.toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the portfolio load error with Retry when there is no data", () => {
    accountStore.setState({
      portfolio: { data: null, status: "error", error: "Network error" },
    });
    render(<Heatmap />);
    expect(
      screen.getByText(
        "Couldn't load your portfolio. Check that the server is running, then retry.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows the empty state and mounts no treemap with zero positions", () => {
    seed([], {});
    render(<Heatmap />);
    expect(screen.getByText("Nothing to map yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Each holding appears here as a tile sized by its weight and colored by its P&L.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(document.querySelector(".recharts-wrapper")).toBeNull();
  });

  it("draws one tile per priced position, signed by its P&L", () => {
    seedThree();
    render(<Heatmap />);
    expect(screen.getByTestId("heatmap-tile-AAPL")).toHaveAttribute("data-pnl-sign", "up");
    expect(screen.getByTestId("heatmap-tile-TSLA")).toHaveAttribute("data-pnl-sign", "down");
    expect(screen.getByTestId("heatmap-tile-MSFT")).toHaveAttribute("data-pnl-sign", "flat");
    expect(screen.getByRole("img", { name: "Holdings map, 3 positions" })).toBeInTheDocument();
  });

  it("labels a large tile with its ticker and signed P&L %", () => {
    seedThree();
    render(<Heatmap />);
    const tile = screen.getByTestId("heatmap-tile-AAPL");
    expect(within(tile).getByText("AAPL")).toBeInTheDocument();
    expect(within(tile).getByText("▲ +1.30%")).toBeInTheDocument();
  });

  it("hides every label on a tile too small to hold one", () => {
    seed([position("AAPL", 1000, 100), position("ZTS", 1, 1)], { AAPL: 100, ZTS: 1 });
    render(<Heatmap />);
    const tiny = screen.getByTestId("heatmap-tile-ZTS");
    expect(tiny.querySelector("text")).toBeNull();
  });

  it("leaves an unpriced position out and lists it as awaiting price", () => {
    seed([position("AAPL", 10, 100), position("ZZZZ", 5, 20)], { AAPL: 101 });
    render(<Heatmap />);
    expect(screen.getByTestId("heatmap-tile-AAPL")).toBeInTheDocument();
    expect(screen.queryByTestId("heatmap-tile-ZZZZ")).toBeNull();
    expect(screen.getByText("Not shown, awaiting price: ZZZZ")).toBeInTheDocument();
  });

  it("selects a ticker on tile click and marks the selected tile", () => {
    seedThree();
    render(<Heatmap />);
    const tile = screen.getByTestId("heatmap-tile-TSLA");
    expect(tile).toHaveAttribute("data-selected", "false");
    act(() => {
      fireEvent.click(tile);
    });
    expect(selectionStore.getState().selected).toBe("TSLA");
    expect(screen.getByTestId("heatmap-tile-TSLA")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("heatmap-tile-AAPL")).toHaveAttribute("data-selected", "false");
  });

  it("shows a tooltip with Qty, Value, Weight and P&L on hover", async () => {
    seedThree();
    render(<Heatmap />);
    fireEvent.mouseOver(screen.getByTestId("heatmap-tile-AAPL"));
    const qty = await screen.findByText("Qty");
    const card = qty.closest("div") as HTMLElement;
    expect(within(card).getByText("AAPL")).toBeInTheDocument();
    expect(within(card).getByText("10")).toBeInTheDocument();
    expect(within(card).getByText("$1,013.00")).toBeInTheDocument();
    expect(within(card).getByText("Weight")).toBeInTheDocument();
    expect(within(card).getByText("Unrealized P&L")).toBeInTheDocument();
    expect(within(card).getByText("+1.30%")).toBeInTheDocument();
  });

  it("shows the color legend from -5% to +5%", () => {
    seedThree();
    render(<Heatmap />);
    expect(screen.getByText("−5%")).toBeInTheDocument();
    expect(screen.getByText("+5%")).toBeInTheDocument();
  });

  describe("AI highlight", () => {
    const overlay = (ticker: string) =>
      screen.getByTestId(`heatmap-tile-${ticker}`).querySelector("rect.highlight-accent-svg");

    it("draws an inset accent overlay between the fill and the labels for source ai", () => {
      seedThree();
      render(<Heatmap />);
      act(() => highlightTickers(["MSFT"], "ai"));

      const tile = screen.getByTestId("heatmap-tile-MSFT");
      expect(tile).toHaveAttribute("data-highlight", "ai");
      const glows = tile.querySelectorAll("rect.highlight-accent-svg");
      expect(glows).toHaveLength(1);
      const glow = glows[0];
      const fill = tile.querySelector("rect") as SVGRectElement;
      const num = (el: Element, name: string) => Number(el.getAttribute(name));
      expect(num(glow, "x")).toBe(num(fill, "x") + 1);
      expect(num(glow, "y")).toBe(num(fill, "y") + 1);
      expect(num(glow, "width")).toBe(num(fill, "width") - 2);
      expect(num(glow, "height")).toBe(num(fill, "height") - 2);
      expect(glow).toHaveAttribute("rx", "3");
      expect(glow).toHaveAttribute("stroke-width", "2");
      expect(glow).toHaveAttribute("pointer-events", "none");
      expect((glow as SVGRectElement).style.stroke).toBe("var(--color-accent)");
      expect((glow as SVGRectElement).style.fill).toBe("var(--color-accent)");

      // After the fill rect, before the labels, so the transient glow sits on the tile.
      const children = Array.from(tile.children);
      expect(children.indexOf(glow)).toBeGreaterThan(children.indexOf(fill));
      expect(children.indexOf(glow)).toBeLessThan(children.indexOf(tile.querySelector("text")!));

      expect(screen.getByTestId("heatmap-tile-AAPL")).not.toHaveAttribute("data-highlight");
      expect(overlay("AAPL")).toBeNull();
    });

    it("keeps the selected outline alongside the glow", () => {
      seedThree();
      render(<Heatmap />);
      act(() => {
        fireEvent.click(screen.getByTestId("heatmap-tile-MSFT"));
      });
      act(() => highlightTickers(["MSFT"], "ai"));
      const tile = screen.getByTestId("heatmap-tile-MSFT");
      expect(tile).toHaveAttribute("data-selected", "true");
      expect(overlay("MSFT")).not.toBeNull();
      // The selected outline is a separate unfilled rect.
      expect(tile.querySelectorAll("rect[fill='none'][stroke-width='2']")).toHaveLength(1);
    });

    it("renders no overlay for a manual (user) highlight", () => {
      seedThree();
      render(<Heatmap />);
      act(() => highlightTickers(["MSFT"], "user"));
      expect(screen.getByTestId("heatmap-tile-MSFT")).not.toHaveAttribute("data-highlight");
      expect(overlay("MSFT")).toBeNull();
    });

    it("removes the overlay when its animation ends", () => {
      seedThree();
      render(<Heatmap />);
      act(() => highlightTickers(["AAPL"], "ai"));
      fireEvent.animationEnd(overlay("AAPL")!);
      expect(overlay("AAPL")).toBeNull();
      expect(screen.getByTestId("heatmap-tile-AAPL")).not.toHaveAttribute("data-highlight");
    });

    it("removes the overlay after 1500 ms", () => {
      vi.useFakeTimers();
      try {
        seedThree();
        render(<Heatmap />);
        act(() => highlightTickers(["AAPL"], "ai"));
        expect(overlay("AAPL")).not.toBeNull();
        act(() => {
          vi.advanceTimersByTime(1500);
        });
        expect(overlay("AAPL")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
