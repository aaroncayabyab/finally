// frontend/features/positions/PositionsTable.test.tsx
// The live positions table (PFUI-03): loading, error, empty and populated states, browser-side
// valuation in server order, unpriced and boundary values, row selection (MKT-04), and the
// "AI did this" cell tint (CHATUI-05).
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PositionsTable } from "@/features/positions/PositionsTable";
import { _resetAccountForTests, accountStore, refreshPortfolio } from "@/lib/account/accountStore";
import type { Portfolio, Position, PriceRow } from "@/lib/api/types";
import { marketStore } from "@/lib/market/marketStore";
import { _resetHighlightsForTests, highlightTickers } from "@/lib/ui/highlightStore";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";
import { mockApi } from "@/testing/mockApi";

const T0 = "2026-12-15T15:30:00.500Z";

function position(ticker: string, quantity: number, avg_cost: number): Position {
  return {
    ticker,
    quantity,
    avg_cost,
    current_price: null,
    market_value: null,
    unrealized_pnl: null,
    unrealized_pnl_percent: null,
  };
}

function portfolio(positions: Position[], cash = 8100): Portfolio {
  return { cash_balance: cash, total_value: null, unrealized_pnl: null, positions };
}

function seed(p: Portfolio): void {
  act(() => accountStore.setState({ portfolio: { data: p, status: "ready", error: null } }));
}

/** One SSE event, rows in the given order. */
function tick(rows: [string, number][]): void {
  const prices: Record<string, PriceRow> = {};
  for (const [ticker, price] of rows) {
    prices[ticker] = {
      ticker,
      price,
      previous_price: price,
      reference_price: price,
      direction: "flat",
      timestamp: T0,
    };
  }
  act(() => marketStore.setState({ prices, firstTickAt: Date.parse(T0) }));
}

const panel = () => screen.getByTestId("positions-table");
const row = (ticker: string) => screen.getByTestId(`position-row-${ticker}`);
const cells = (ticker: string) =>
  Array.from(row(ticker).querySelectorAll("td")).map((td) => td.textContent);
const rowTickers = () =>
  Array.from(document.querySelectorAll("[data-testid^='position-row-']")).map((el) =>
    el.getAttribute("data-testid")?.replace("position-row-", ""),
  );

describe("PositionsTable", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetSelectionForTests();
    _resetHighlightsForTests();
  });

  afterEach(() => {
    _resetHighlightsForTests();
    vi.useRealTimers();
  });

  it("shows 3 skeleton rows while the portfolio loads, with no count", () => {
    render(<PositionsTable />);
    act(() =>
      accountStore.setState({ portfolio: { data: null, status: "loading", error: null } }),
    );
    expect(panel().querySelector("[data-state='loading']")?.children).toHaveLength(3);
    expect(panel().querySelector("table")).toBeNull();
    const heading = within(panel()).getByRole("heading", { name: "Positions" });
    expect(heading.parentElement).toHaveTextContent(/^Positions$/);
  });

  it("shows the load error with a Retry that refetches", async () => {
    const api = mockApi({
      "GET /api/portfolio": { status: 500, body: { detail: "boom" } },
    });
    render(<PositionsTable />);
    await act(async () => {
      await refreshPortfolio();
    });
    expect(
      screen.getByText(
        "Couldn't load your portfolio. Check that the server is running, then retry.",
      ),
    ).toBeInTheDocument();

    mockApi({
      "GET /api/portfolio": { status: 200, body: portfolio([position("AAPL", 10, 190)]) },
    });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("position-row-AAPL")).toBeInTheDocument();
    expect(api.calls).toHaveLength(1);
  });

  it("shows the empty state, not an empty table, at zero positions", () => {
    render(<PositionsTable />);
    seed(portfolio([], 10000));
    expect(screen.getByText("No positions yet")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Buy shares from the trade bar to open your first position. Or ask FinAlly.",
      ),
    ).toBeInTheDocument();
    expect(panel().querySelector("table")).toBeNull();
    const heading = within(panel()).getByRole("heading", { name: "Positions" });
    expect(heading.parentElement).toHaveTextContent(/^Positions0$/);
  });

  it("renders one position valued at its live price, titled with the count 1", () => {
    render(<PositionsTable />);
    seed(portfolio([position("AAPL", 10, 190)]));
    tick([["AAPL", 192.5]]);

    const heading = within(panel()).getByRole("heading", { name: "Positions" });
    expect(heading.parentElement).toHaveTextContent(/^Positions1$/);
    const headers = within(panel())
      .getAllByRole("columnheader")
      .map((th) => th.textContent);
    expect(headers).toEqual(["Ticker", "Qty", "Avg cost", "Price", "Unrealized P&L", "% Change"]);
    expect(within(panel()).getAllByRole("columnheader")[0]).toHaveClass("sticky");
    expect(cells("AAPL")).toEqual(["AAPL", "10", "$190.00", "$192.50", "▲ +$25.00", "▲ +1.32%"]);
    const tds = row("AAPL").querySelectorAll("td");
    expect(tds[4]).toHaveClass("text-up");
    expect(tds[5]).toHaveClass("text-up");

    // Live, in place: a lower price turns the P&L negative.
    tick([["AAPL", 189]]);
    expect(cells("AAPL")).toEqual(["AAPL", "10", "$190.00", "$189.00", "▼ −$10.00", "▼ −0.53%"]);
    expect(row("AAPL").querySelectorAll("td")[4]).toHaveClass("text-down");
    // No flash classes on table prices.
    expect(row("AAPL").innerHTML).not.toMatch(/flash-/);
  });

  it("shows a 0.0001-share position and a P&L that rounds to zero without a sign", () => {
    render(<PositionsTable />);
    seed(portfolio([position("TINY", 0.0001, 100), position("FLAT", 5, 50)]));
    tick([
      ["TINY", 100.04],
      ["FLAT", 50],
    ]);
    // 0.0001 x $100.04 and 0.0001 x $100.00 are both 1 cent, so the P&L is exactly $0.00.
    expect(cells("TINY")).toEqual(["TINY", "0.0001", "$100.00", "$100.04", "$0.00", "▲ +0.04%"]);
    expect(cells("FLAT")).toEqual(["FLAT", "5", "$50.00", "$50.00", "$0.00", "0.00%"]);
  });

  it("shows a dash in the price-derived cells of an unpriced position, keeping qty and cost", () => {
    render(<PositionsTable />);
    seed(portfolio([position("AAPL", 10, 190), position("ZZZZ", 3, 12.5)]));
    tick([["AAPL", 192.5]]);
    expect(cells("ZZZZ")).toEqual(["ZZZZ", "3", "$12.50", "—", "—", "—"]);
    const tds = row("ZZZZ").querySelectorAll("td");
    for (const i of [3, 4, 5]) expect(tds[i]).toHaveClass("text-ink-muted");
  });

  it("keeps server order when SSE events list tickers in a different order", () => {
    render(<PositionsTable />);
    seed(portfolio([position("MSFT", 1, 400), position("AAPL", 2, 190), position("NVDA", 1, 500)]));
    tick([
      ["AAPL", 191],
      ["NVDA", 501],
      ["MSFT", 401],
    ]);
    expect(rowTickers()).toEqual(["MSFT", "AAPL", "NVDA"]);
    tick([
      ["NVDA", 502],
      ["AAPL", 192],
      ["MSFT", 402],
    ]);
    expect(rowTickers()).toEqual(["MSFT", "AAPL", "NVDA"]);
  });

  it("selects a ticker on row click, bumping selectSeq once, and marks the selected row", async () => {
    render(<PositionsTable />);
    seed(portfolio([position("AAPL", 10, 190), position("MSFT", 1, 400)]));
    tick([
      ["AAPL", 192.5],
      ["MSFT", 401],
    ]);
    expect(row("AAPL")).toHaveAttribute("data-selected", "false");

    await userEvent.click(within(row("AAPL")).getByText("$192.50"));
    expect(selectionStore.getState()).toEqual({ selected: "AAPL", selectSeq: 1 });
    expect(row("AAPL")).toHaveAttribute("data-selected", "true");
    expect(row("AAPL")).toHaveClass("glow-selected");
    expect(row("MSFT")).toHaveAttribute("data-selected", "false");

    // The ticker button selects too, once per click (keyboard path).
    await userEvent.click(within(row("MSFT")).getByRole("button", { name: "MSFT" }));
    expect(selectionStore.getState()).toEqual({ selected: "MSFT", selectSeq: 2 });
    expect(row("MSFT")).toHaveAttribute("data-selected", "true");
    expect(row("AAPL")).not.toHaveClass("glow-selected");
  });

  describe("AI highlight", () => {
    const tds = (ticker: string) => Array.from(row(ticker).querySelectorAll("td"));

    function seedTwo(): void {
      seed(portfolio([position("AAPL", 10, 190), position("MSFT", 1, 400)]));
      tick([
        ["AAPL", 192.5],
        ["MSFT", 401],
      ]);
    }

    it("tints every cell of the affected row with source ai for 1500 ms", () => {
      vi.useFakeTimers();
      render(<PositionsTable />);
      seedTwo();
      act(() => highlightTickers(["MSFT"], "ai"));

      expect(row("MSFT")).toHaveAttribute("data-highlight", "ai");
      expect(tds("MSFT")).toHaveLength(6);
      for (const td of tds("MSFT")) expect(td).toHaveClass("highlight-accent-fill");
      // The row itself carries no box-shadow glow; other rows are untouched.
      expect(row("MSFT")).not.toHaveClass("highlight-accent");
      expect(row("AAPL")).not.toHaveAttribute("data-highlight");
      for (const td of tds("AAPL")) expect(td).not.toHaveClass("highlight-accent-fill");

      // A live tick that recolors the P&L cells keeps the tint.
      tick([
        ["AAPL", 192.5],
        ["MSFT", 399],
      ]);
      expect(tds("MSFT")[4]).toHaveClass("text-down", "highlight-accent-fill");

      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(row("MSFT")).not.toHaveAttribute("data-highlight");
      for (const td of tds("MSFT")) expect(td).not.toHaveClass("highlight-accent-fill");
    });

    it("ignores a manual (user) highlight", () => {
      render(<PositionsTable />);
      seedTwo();
      act(() => highlightTickers(["MSFT"], "user"));
      expect(row("MSFT")).not.toHaveAttribute("data-highlight");
      for (const td of tds("MSFT")) expect(td).not.toHaveClass("highlight-accent-fill");
    });

    it("ends the tint on a cell's animationend", () => {
      render(<PositionsTable />);
      seedTwo();
      act(() => highlightTickers(["AAPL"], "ai"));
      fireEvent.animationEnd(tds("AAPL")[2]);
      expect(row("AAPL")).not.toHaveAttribute("data-highlight");
      for (const td of tds("AAPL")) expect(td).not.toHaveClass("highlight-accent-fill");
    });

    it("shows only the remaining tint on a row that mounts mid-glow", () => {
      vi.useFakeTimers();
      render(<PositionsTable />);
      seed(portfolio([position("AAPL", 10, 190)]));
      act(() => highlightTickers(["MSFT"], "ai"));
      act(() => {
        vi.advanceTimersByTime(600);
      });
      // The post-reply refetch brings the new position 600 ms into the glow.
      seed(portfolio([position("AAPL", 10, 190), position("MSFT", 1, 400)]));
      expect(row("MSFT")).toHaveAttribute("data-highlight", "ai");
      for (const td of tds("MSFT")) {
        expect(td).toHaveClass("highlight-accent-fill");
        expect(td.style.animationDelay).toBe("-600ms");
      }
      act(() => {
        vi.advanceTimersByTime(900);
      });
      expect(row("MSFT")).not.toHaveAttribute("data-highlight");
    });
  });
});
