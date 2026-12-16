// frontend/features/chat/Receipt.test.tsx
// Receipts (03-UI-SPEC "Receipts", CHATUI-03): the action phrase for every trade and watchlist
// outcome, the per-receipt test hooks and status word, the verbatim failure reason, and the list
// that shows every action of a reply in execution order with no collapsing.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ChatActions, TradeAction, WatchlistAction } from "@/lib/api/types";

import { Receipt, ReceiptList, receiptPhrase } from "./Receipt";

const trade = (over: Partial<TradeAction> = {}): TradeAction => ({
  ticker: "NVDA",
  side: "buy",
  quantity: 10,
  price: 812.4,
  status: "executed",
  error: null,
  ...over,
});

const watch = (over: Partial<WatchlistAction> = {}): WatchlistAction => ({
  ticker: "PYPL",
  action: "add",
  status: "executed",
  error: null,
  ...over,
});

describe("receiptPhrase", () => {
  it.each([
    ["an executed buy", trade(), "Bought 10 NVDA at $812.40"],
    [
      "an executed sell",
      trade({ ticker: "AAPL", side: "sell", quantity: 1, price: 192.5 }),
      "Sold 1 AAPL at $192.50",
    ],
    ["a failed buy", trade({ status: "failed", price: null }), "Buy 10 NVDA"],
    [
      "a failed sell",
      trade({ ticker: "AAPL", side: "sell", quantity: 1, price: null, status: "failed" }),
      "Sell 1 AAPL",
    ],
    ["a fractional quantity", trade({ quantity: 0.5 }), "Bought 0.5 NVDA at $812.40"],
    ["a 4-decimal quantity", trade({ quantity: 1.2345 }), "Bought 1.2345 NVDA at $812.40"],
    ["a null quantity", trade({ quantity: null, status: "failed", price: null }), "Buy — NVDA"],
    ["an executed trade with no price", trade({ price: null }), "Bought 10 NVDA"],
  ])("phrases %s", (_, action, phrase) => {
    expect(receiptPhrase({ kind: "trade", action })).toBe(phrase);
  });

  it.each([
    ["an executed add", watch(), "Added PYPL to watchlist"],
    ["an executed remove", watch({ action: "remove" }), "Removed PYPL from watchlist"],
    ["a failed add", watch({ status: "failed" }), "Add PYPL to watchlist"],
    ["a failed remove", watch({ action: "remove", status: "failed" }), "Remove PYPL from watchlist"],
  ])("phrases %s", (_, action, phrase) => {
    expect(receiptPhrase({ kind: "watchlist", action })).toBe(phrase);
  });
});

describe("Receipt", () => {
  it("renders an executed trade with its hooks, phrase and status word", () => {
    render(
      <ul>
        <Receipt receipt={{ kind: "trade", action: trade() }} />
      </ul>,
    );
    const receipt = screen.getByTestId("chat-receipt");
    expect(screen.getByRole("listitem")).toBe(receipt);
    expect(receipt).toHaveAttribute("data-kind", "trade");
    expect(receipt).toHaveAttribute("data-status", "executed");
    expect(receipt).toHaveAttribute("data-ticker", "NVDA");
    expect(receipt).toHaveTextContent("Bought 10 NVDA at $812.40");
    expect(receipt).toHaveTextContent("Executed");
    expect(within(receipt).getByTitle("Bought 10 NVDA at $812.40")).toBeInTheDocument();
    // The ticker is set in Geist Mono 600.
    const ticker = within(receipt).getByText("NVDA");
    expect(ticker).toHaveClass("font-mono", "font-semibold");
  });

  it("shows a failed action's server error verbatim on a second line", () => {
    const error = "Insufficient shares <for> AAPL: you hold 0";
    render(
      <ul>
        <Receipt
          receipt={{
            kind: "trade",
            action: trade({
              ticker: "AAPL",
              side: "sell",
              quantity: 1,
              price: null,
              status: "failed",
              error,
            }),
          }}
        />
      </ul>,
    );
    const receipt = screen.getByTestId("chat-receipt");
    expect(receipt).toHaveAttribute("data-status", "failed");
    expect(receipt).toHaveTextContent("Sell 1 AAPL");
    expect(receipt).toHaveTextContent("Failed");
    expect(within(receipt).getByText(error)).toBeInTheDocument();
  });

  it("renders a failed watchlist change with its reason", () => {
    render(
      <ul>
        <Receipt
          receipt={{
            kind: "watchlist",
            action: watch({ ticker: "ZZZZZZZZZZZZ", status: "failed", error: "Invalid ticker" }),
          }}
        />
      </ul>,
    );
    const receipt = screen.getByTestId("chat-receipt");
    expect(receipt).toHaveAttribute("data-kind", "watchlist");
    expect(receipt).toHaveAttribute("data-ticker", "ZZZZZZZZZZZZ");
    expect(receipt).toHaveTextContent("Add ZZZZZZZZZZZZ to watchlist");
    expect(receipt).toHaveTextContent("Invalid ticker");
  });
});

describe("ReceiptList", () => {
  it("lists every action, watchlist changes first, with no collapsing", () => {
    const actions: ChatActions = {
      trades: Array.from({ length: 20 }, (_, i) =>
        i < 10
          ? trade({ ticker: `T${String.fromCharCode(65 + i)}` })
          : trade({
              ticker: `T${String.fromCharCode(65 + i)}`,
              status: "failed",
              price: null,
              error: "Not executed: at most 10 trades per reply",
            }),
      ),
      watchlist_changes: Array.from({ length: 20 }, (_, i) =>
        i < 10
          ? watch({ ticker: `W${String.fromCharCode(65 + i)}` })
          : watch({
              ticker: `W${String.fromCharCode(65 + i)}`,
              status: "failed",
              error: "Not executed: at most 10 watchlist changes per reply",
            }),
      ),
    };
    render(<ReceiptList actions={actions} />);
    const list = screen.getByRole("list", { name: "Actions" });
    const receipts = within(list).getAllByTestId("chat-receipt");
    expect(receipts).toHaveLength(40);
    expect(receipts.slice(0, 20).every((r) => r.dataset.kind === "watchlist")).toBe(true);
    expect(receipts.slice(20).every((r) => r.dataset.kind === "trade")).toBe(true);
    expect(receipts[0]).toHaveAttribute("data-ticker", "WA");
    expect(receipts[20]).toHaveAttribute("data-ticker", "TA");
    expect(receipts[39]).toHaveTextContent("Not executed: at most 10 trades per reply");
    expect(receipts[19]).toHaveTextContent("Not executed: at most 10 watchlist changes per reply");
  });

  it("shows mixed outcomes with their own icon word and reason", () => {
    render(
      <ReceiptList
        actions={{
          watchlist_changes: [watch()],
          trades: [
            trade({
              ticker: "AAPL",
              side: "sell",
              quantity: 1,
              price: null,
              status: "failed",
              error: "Insufficient shares",
            }),
          ],
        }}
      />,
    );
    const [added, sold] = screen.getAllByTestId("chat-receipt");
    expect(added).toHaveTextContent("Executed");
    expect(added).not.toHaveTextContent("Failed");
    expect(sold).toHaveTextContent("Failed");
    expect(sold).toHaveTextContent("Insufficient shares");
  });

  it.each([
    ["empty lists", { watchlist_changes: [], trades: [] }],
    ["no actions", null],
  ])("renders no list for %s", (_, actions) => {
    const { container } = render(<ReceiptList actions={actions} />);
    expect(screen.queryByRole("list")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("renders one receipt in the same list layout, with no count text", () => {
    render(<ReceiptList actions={{ watchlist_changes: [], trades: [trade()] }} />);
    const list = screen.getByRole("list", { name: "Actions" });
    expect(within(list).getAllByTestId("chat-receipt")).toHaveLength(1);
    expect(list.textContent).not.toMatch(/\b1 action/);
  });
});
