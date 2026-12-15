// frontend/features/Workstation.test.tsx
// Tracer: fetch + EventSource through the account and market stores to rendered rows.
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { Workstation } from "@/features/Workstation";
import { accountStore } from "@/lib/account/accountStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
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

describe("Workstation", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    accountStore.setState(accountStore.getInitialState(), true);
  });

  it("renders watchlist rows in server order with live SSE prices", async () => {
    const api = mockApi({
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
});
