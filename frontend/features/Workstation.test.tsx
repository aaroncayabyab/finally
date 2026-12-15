// frontend/features/Workstation.test.tsx
// Tracer: fetch + EventSource through the account and market stores to rendered rows, plus the
// shell: panel frames, the live connection pill, default selection and the empty chat slot.
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";
import { FakeEventSource } from "@/testing/fakeEventSource";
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
  });
}

describe("Workstation", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetSelectionForTests();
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
    expect(screen.getByTestId("price-NVDA")).toHaveTextContent("$500.12");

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

    expect(screen.getByRole("heading", { level: 1, name: "FinAlly" })).toBeInTheDocument();
    expect(screen.getByText("Portfolio value")).toBeInTheDocument();
    expect(screen.getByText("Cash")).toBeInTheDocument();
    expect(screen.getByText("Unrealized P&L")).toBeInTheDocument();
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

  it("keeps the Phase 3 chat slot empty", async () => {
    mockDefaultApi();
    render(<Workstation />);
    await screen.findByTestId("watchlist-row-NVDA");

    const slot = screen.getByTestId("chat-slot");
    expect(slot).toHaveAttribute("data-slot", "chat");
    expect(slot).toBeEmptyDOMElement();
  });
});
