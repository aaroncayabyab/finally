// frontend/features/Workstation.test.tsx
// Tracer: fetch + EventSource through the account and market stores to rendered rows, plus the
// shell: panel frames, the live connection pill, default selection and the chat slot.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { _resetChatLayoutForTests } from "@/lib/chat/chatLayoutStore";
import { _resetChatForTests } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetHighlightsForTests } from "@/lib/ui/highlightStore";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { FakeEventSource } from "@/testing/fakeEventSource";
import { desktop, stubMatchMedia } from "@/testing/media";
import { mockApi } from "@/testing/mockApi";

function sseRow(ticker: string, price: number, timestamp: string) {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp,
  };
}

function mockDefaultApi() {
  return mockApi({
    "GET /api/watchlist": {
      status: 200,
      body: {
        tickers: [
          { ticker: "NVDA", price: 500.12, previous_price: 500.0, reference_price: 499.0 },
          { ticker: "AAPL", price: 190.0, previous_price: 190.0, reference_price: 190.0 },
        ],
      },
    },
    "GET /api/portfolio": {
      status: 200,
      body: { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] },
    },
    "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    "GET /api/chat": { status: 200, body: { messages: [] } },
  });
}

describe("Workstation", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetSelectionForTests();
    _resetHighlightsForTests();
    _resetToastsForTests();
    _resetChatLayoutForTests();
    localStorage.clear();
  });

  it("renders watchlist rows in server order with live SSE prices", async () => {
    const api = mockDefaultApi();

    const { unmount } = render(<Workstation />);

    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.latest();
    expect(source.url).toBe("/api/stream/prices");

    const nvda = await screen.findByTestId("watchlist-row-NVDA");
    const aapl = screen.getByTestId("watchlist-row-AAPL");
    // NVDA precedes AAPL in the DOM: the order of GET /api/watchlist, not alphabetical.
    expect(nvda.compareDocumentPosition(aapl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Before the first SSE event the price cell is a skeleton, whatever the REST entry
    // carries (UI-SPEC Loading States; plan 02-06 FlashPrice).
    expect(screen.queryByTestId("price-NVDA")).toBeNull();

    act(() => {
      source.emitOpen();
      source.emitMessage({
        prices: [
          sseRow("AAPL", 192.5, "2026-12-15T15:30:00.500Z"),
          sseRow("NVDA", 501.0, "2026-12-15T15:30:00.500Z"),
        ],
      });
    });

    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$192.50");
    expect(screen.getByTestId("price-NVDA")).toHaveTextContent("$501.00");
    expect(screen.getByTestId("chat-slot")).toBeInTheDocument();
    expect(api.calls.map((c) => `${c.method} ${c.path}`).sort()).toEqual([
      "GET /api/chat",
      "GET /api/portfolio",
      "GET /api/portfolio/history",
      "GET /api/watchlist",
    ]);

    unmount();
    expect(source.closed).toBe(true);
  });

  it("shows the connection pill as connecting until the stream opens, then connected", async () => {
    mockDefaultApi();
    render(<Workstation />);

    const pill = screen.getByTestId("connection-status");
    expect(pill).toHaveAttribute("data-state", "connecting");
    expect(pill).toHaveTextContent("Connecting…");

    act(() => FakeEventSource.latest().emitOpen());

    expect(screen.getByTestId("connection-status")).toHaveAttribute("data-state", "connected");
    expect(screen.getByTestId("connection-status")).toHaveTextContent("Live");
    await screen.findByTestId("watchlist-row-NVDA");
  });

  it("renders the header stats, the trade bar and the positions frame", async () => {
    mockDefaultApi();
    render(<Workstation />);

    const header = within(screen.getByRole("banner"));
    expect(header.getByRole("heading", { level: 1, name: "FinAlly" })).toBeInTheDocument();
    expect(header.getByText("Portfolio value")).toBeInTheDocument();
    expect(header.getByText("Cash")).toBeInTheDocument();
    expect(header.getByText("Unrealized P&L")).toBeInTheDocument();
    expect(header.getByTestId("connection-status")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Trade" })).toBeInTheDocument();

    const positions = screen.getByTestId("positions-table");
    expect(positions).toHaveTextContent("Positions");
    // Skeleton rows while the portfolio loads.
    expect(positions.querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0);
    await screen.findByTestId("watchlist-row-NVDA");
  });

  it("selects the first watchlist ticker in server order once the watchlist loads", async () => {
    mockDefaultApi();
    render(<Workstation />);

    expect(selectionStore.getState().selected).toBeNull();
    await screen.findByTestId("watchlist-row-NVDA");
    await waitFor(() => expect(selectionStore.getState().selected).toBe("NVDA"));
    // A default selection is not a user selection, so the trade bar is not prefilled.
    expect(selectionStore.getState().selectSeq).toBe(0);
  });

  it("renders the main chart, heatmap and P&L chart frames in the center column", async () => {
    mockDefaultApi();
    render(<Workstation />);

    const chart = screen.getByTestId("main-chart");
    expect(chart).toHaveAttribute("data-ticker", "");
    expect(screen.getByTestId("heatmap")).toHaveTextContent("Holdings map");
    expect(screen.getByTestId("pnl-chart")).toHaveTextContent("Portfolio value");
    expect(screen.getByRole("region", { name: "Holdings map" })).toBe(screen.getByTestId("heatmap"));
    expect(screen.getByRole("region", { name: "Portfolio value" })).toBe(
      screen.getByTestId("pnl-chart"),
    );

    await screen.findByTestId("watchlist-row-NVDA");
    await waitFor(() =>
      expect(screen.getByTestId("main-chart")).toHaveAttribute("data-ticker", "NVDA"),
    );

    // Center column order: main chart, trade bar, heatmap, P&L chart, positions.
    const order = [
      screen.getByTestId("main-chart"),
      screen.getByRole("region", { name: "Trade" }),
      screen.getByTestId("heatmap"),
      screen.getByTestId("pnl-chart"),
      screen.getByTestId("positions-table"),
    ];
    for (let i = 1; i < order.length; i += 1) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("selects the row that took its place when the selected row is removed", async () => {
    // The full shell mounts SelectionSync, whose reconcile runs on every watchlist refetch. The
    // hand-off must land before that refetch, or the reconcile falls back to the first row
    // (review WR-01).
    const entry = (ticker: string, price: number) => ({
      ticker,
      price,
      previous_price: price,
      reference_price: price,
    });
    let list = [entry("AAPL", 190), entry("NVDA", 500), entry("MSFT", 420)];
    mockApi({
      "GET /api/watchlist": () => ({ status: 200, body: { tickers: list } }),
      "GET /api/portfolio": {
        status: 200,
        body: { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] },
      },
      "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    "GET /api/chat": { status: 200, body: { messages: [] } },
      "DELETE /api/watchlist/NVDA": { status: 204 },
    });
    const user = userEvent.setup();
    render(<Workstation />);

    await user.click(await screen.findByTestId("watchlist-row-NVDA"));
    await waitFor(() => expect(selectionStore.getState().selected).toBe("NVDA"));

    list = [entry("AAPL", 190), entry("MSFT", 420)];
    await user.click(screen.getByTestId("watchlist-remove-NVDA"));

    await waitFor(() => expect(screen.queryByTestId("watchlist-row-NVDA")).toBeNull());
    expect(selectionStore.getState().selected).toBe("MSFT");
    expect(screen.getByTestId("watchlist-row-MSFT")).toHaveAttribute("data-selected", "true");
    await waitFor(() =>
      expect(screen.getByTestId("main-chart")).toHaveAttribute("data-ticker", "MSFT"),
    );
  });

  it("leaves the chat slot empty below 1280 px, with the panel in the drawer", async () => {
    mockDefaultApi();
    render(<Workstation />);
    await screen.findByTestId("watchlist-row-NVDA");

    const slot = screen.getByTestId("chat-slot");
    expect(slot).toHaveAttribute("data-slot", "chat");
    expect(slot).toBeEmptyDOMElement();
    expect(slot).toHaveClass("empty:hidden", "xl:pl-4");
    expect(within(screen.getByTestId("chat-drawer")).getByTestId("chat-panel")).toBeInTheDocument();
  });

  it("docks the chat panel in the chat slot from 1280 px up, with a collapse control", async () => {
    stubMatchMedia(desktop);
    mockDefaultApi();
    render(<Workstation />);
    await screen.findByTestId("watchlist-row-NVDA");

    const slot = screen.getByTestId("chat-slot");
    expect(within(slot).queryByTestId("chat-collapse") !== null).toBe(true);
    expect(slot).toHaveAttribute("data-slot", "chat");
    expect(within(slot).getByTestId("chat-panel")).toBeInTheDocument();
  });

  it("glows the AAPL position row after 'buy 1 AAPL' in the docked chat", async () => {
    stubMatchMedia(desktop);
    const aapl = {
      ticker: "AAPL",
      quantity: 1,
      avg_cost: 190,
      current_price: 190,
      market_value: 190,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    };
    let positions: (typeof aapl)[] = [];
    mockApi({
      "GET /api/watchlist": {
        status: 200,
        body: {
          tickers: [{ ticker: "AAPL", price: 190, previous_price: 190, reference_price: 190 }],
        },
      },
      "GET /api/portfolio": () => ({
        status: 200,
        body: { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions },
      }),
      "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
      "GET /api/chat": { status: 200, body: { messages: [] } },
      "POST /api/chat": () => {
        positions = [aapl]; // the server executed the trade before replying
        return {
          status: 200,
          body: {
            role: "assistant",
            content: "Buying 1 share of AAPL.",
            actions: {
              watchlist_changes: [],
              trades: [
                {
                  ticker: "AAPL",
                  side: "buy",
                  quantity: 1,
                  price: 190,
                  status: "executed",
                  error: null,
                },
              ],
            },
            created_at: "2026-12-15T15:30:00Z",
          },
        };
      },
    });
    const user = userEvent.setup();
    render(<Workstation />);
    await screen.findByTestId("watchlist-row-AAPL");
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeEnabled());

    await user.type(screen.getByTestId("chat-input"), "buy 1 AAPL");
    await user.click(screen.getByTestId("chat-send"));

    const row = await screen.findByTestId("position-row-AAPL");
    await waitFor(() => expect(row.getAttribute("data-highlight")).toBe("ai"));
  });
});
