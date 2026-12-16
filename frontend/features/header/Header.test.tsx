// frontend/features/header/Header.test.tsx
// The header's live account figures (UI-04, UI-08): skeletons until both the portfolio and the
// first SSE event arrive (even an empty one, review WR-03), then total, cash and signed P&L
// valued at live prices in the browser.
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Header } from "@/features/header/Header";
import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import type { Portfolio, Position, PriceRow } from "@/lib/api/types";
import { _resetChatLayoutForTests, openChatDrawer } from "@/lib/chat/chatLayoutStore";
import { _resetChatForTests, chatStore } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests, connectPrices } from "@/lib/market/priceStream";
import { FakeEventSource } from "@/testing/fakeEventSource";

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

function portfolio(cash: number, positions: Position[] = []): Portfolio {
  return { cash_balance: cash, total_value: null, unrealized_pnl: null, positions };
}

function row(ticker: string, price: number): PriceRow {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp: T0,
  };
}

function seedPortfolio(p: Portfolio): void {
  act(() => accountStore.setState({ portfolio: { data: p, status: "ready", error: null } }));
}

/** Deliver a price event; it sets received, and the first one firstTickAt, as applyEvent does. */
function tick(prices: Record<string, number>): void {
  const rows: Record<string, PriceRow> = {};
  for (const [t, p] of Object.entries(prices)) rows[t] = row(t, p);
  act(() =>
    marketStore.setState((s) => ({
      prices: rows,
      received: true,
      firstTickAt: s.firstTickAt ?? Date.parse(T0),
    })),
  );
}

const banner = () => within(screen.getByRole("banner"));

describe("Header", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    FakeEventSource.reset();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetChatLayoutForTests();
  });

  afterEach(() => {
    _resetPriceStreamForTests();
  });

  it("shows skeletons until both the portfolio and the first price event have arrived", () => {
    render(<Header />);
    expect(banner().queryByTestId("header-total")).toBeNull();
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(3);

    // Portfolio alone is not enough: the first SSE event is still missing.
    seedPortfolio(portfolio(10000));
    expect(banner().queryByTestId("header-total")).toBeNull();
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(3);

    tick({});
    expect(banner().getByTestId("header-total")).toHaveTextContent("$10,000.00");
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(0);
  });

  it("leaves the skeletons after an empty first price event", () => {
    render(<Header />);
    seedPortfolio(portfolio(10000));
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(3);

    // Nothing is priced (empty watchlist, no positions): the connect-time full state is empty.
    connectPrices();
    const source = FakeEventSource.latest();
    act(() => {
      source.emitOpen();
      source.emitMessage({ prices: [] });
    });

    expect(banner().getByTestId("header-total")).toHaveTextContent("$10,000.00");
    expect(banner().getByTestId("header-cash")).toHaveTextContent("$10,000.00");
    expect(banner().getByTestId("header-pnl")).toHaveTextContent("$0.00");
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(0);
  });

  it("values the account at live prices and updates in place on every tick", () => {
    render(<Header />);
    seedPortfolio(portfolio(8100, [position("AAPL", 10, 190)]));
    tick({ AAPL: 192.5 });

    const total = banner().getByTestId("header-total");
    expect(total).toHaveTextContent("$10,025.00");
    expect(total).toHaveClass("tabular-nums", "whitespace-nowrap", "text-[28px]");
    expect(banner().getByTestId("header-cash")).toHaveTextContent("$8,100.00");
    const pnl = banner().getByTestId("header-pnl");
    expect(within(pnl).getByText("▲ +$25.00")).toHaveClass("text-up");
    expect(within(pnl).getByText("▲ +1.32%")).toHaveClass("text-up");

    tick({ AAPL: 189 });
    // The same element, updated in place.
    expect(banner().getByTestId("header-total")).toBe(total);
    expect(total).toHaveTextContent("$9,990.00");
    expect(within(pnl).getByText("▼ −$10.00")).toHaveClass("text-down");
    expect(within(pnl).getByText("▼ −0.53%")).toHaveClass("text-down");
    expect(banner().getByTestId("header-cash")).toHaveTextContent("$8,100.00");
  });

  it("shows a dash for the total and the P&L when a held ticker has no price, keeping cash", () => {
    render(<Header />);
    seedPortfolio(portfolio(8100, [position("AAPL", 10, 190), position("ZZZZ", 1, 50)]));
    tick({ AAPL: 192.5 });

    expect(banner().getByTestId("header-total")).toHaveTextContent(/^—$/);
    expect(banner().getByTestId("header-total")).toHaveClass("text-ink-muted");
    expect(banner().getByTestId("header-pnl")).toHaveTextContent(/^—$/);
    expect(banner().getByTestId("header-cash")).toHaveTextContent("$8,100.00");
  });

  it("shows cash as the total and a zero P&L without sign or glyph when nothing is held", () => {
    render(<Header />);
    seedPortfolio(portfolio(10000));
    tick({ AAPL: 192.5 });

    expect(banner().getByTestId("header-total")).toHaveTextContent("$10,000.00");
    expect(banner().getByTestId("header-cash")).toHaveTextContent("$10,000.00");
    const pnl = banner().getByTestId("header-pnl");
    expect(pnl).toHaveTextContent(/^\$0\.000\.00%$/);
    expect(within(pnl).getByText("$0.00")).toHaveClass("text-ink-muted");
    expect(within(pnl).getByText("0.00%")).toHaveClass("text-ink-muted");
  });

  it("renders a 7-figure total in full with grouping", () => {
    render(<Header />);
    seedPortfolio(portfolio(1_234_567.89));
    tick({});
    expect(banner().getByTestId("header-total")).toHaveTextContent("$1,234,567.89");
  });

  it("shows dashes instead of skeletons when the portfolio failed to load", () => {
    render(<Header />);
    act(() =>
      accountStore.setState({ portfolio: { data: null, status: "error", error: "boom" } }),
    );
    tick({});
    expect(banner().getByTestId("header-total")).toHaveTextContent(/^—$/);
    expect(banner().getByTestId("header-cash")).toHaveTextContent(/^—$/);
    expect(banner().getByTestId("header-pnl")).toHaveTextContent(/^—$/);
    expect(screen.getByRole("banner").querySelectorAll("[data-skeleton]")).toHaveLength(0);
  });

  it("keeps the brand and the connection pill", () => {
    render(<Header />);
    expect(banner().getByRole("heading", { level: 1, name: "FinAlly" })).toBeInTheDocument();
    expect(banner().getByTestId("connection-status")).toHaveAttribute("data-state", "connecting");
  });

  it("renders the chat toggle between the status pill and Reset account", () => {
    render(<Header />);
    expect(banner().queryByTestId("chat-toggle") !== null).toBe(true);

    const pill = banner().getByTestId("connection-status");
    const toggle = banner().getByTestId("chat-toggle");
    const reset = banner().getByTestId("reset-button");
    expect(pill.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toggle.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The same right-aligned group as the pill and Reset.
    expect(toggle.parentElement).toBe(reset.parentElement);
  });

  it("names, sizes and hides the chat toggle as the UI-SPEC says", () => {
    render(<Header />);
    const toggle = banner().getByTestId("chat-toggle");

    expect(toggle).toHaveAccessibleName("Open FinAlly AI");
    expect(toggle).toHaveAttribute("title", "FinAlly AI");
    expect(toggle).toHaveAttribute("aria-controls", "chat-drawer");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("data-variant", "ghost");
    expect(toggle).toHaveClass("size-8", "p-0", "pointer-coarse:size-11", "xl:hidden");
    expect(toggle).toHaveClass("text-ink-muted", "enabled:hover:text-ink");
    expect(toggle.querySelector("svg")).not.toHaveClass("animate-spin");

    act(() => openChatDrawer());
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("swaps the toggle icon for a spinner and says so while a reply is pending", () => {
    render(<Header />);
    act(() => chatStore.setState({ pending: true }));

    const toggle = banner().getByTestId("chat-toggle");
    expect(toggle).toHaveAccessibleName("Open FinAlly AI (replying)");
    expect(toggle.querySelector("svg")).toHaveClass("animate-spin", "motion-reduce:animate-none");
    expect(toggle).toHaveClass("size-8");

    act(() => chatStore.setState({ pending: false }));
    expect(toggle).toHaveAccessibleName("Open FinAlly AI");
  });

  it("wraps to two rows below lg and is one 64 px row from lg up", () => {
    render(<Header />);
    const header = screen.getByRole("banner");
    expect(header).toHaveClass("flex-wrap", "lg:h-16", "lg:flex-nowrap", "lg:py-0");
    expect(header).not.toHaveClass("md:h-16", "md:flex-nowrap", "md:py-0");

    // The stats group: second row below lg, inline from lg up.
    const stats = banner().getByText("Portfolio value").parentElement?.parentElement;
    expect(stats).toHaveClass("order-last", "w-full", "lg:order-none", "lg:w-auto");
    expect(stats).not.toHaveClass("md:order-none", "md:w-auto");
  });
});
