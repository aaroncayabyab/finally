// frontend/features/trade/TradeBar.test.tsx
// The trade bar (PFUI-04): click-time validation, exactly one trade per click, confirmation only
// after the server answers (prohibition 2), no Enter-key trades (prohibition 1), verbatim server
// errors and prefill from explicit selections without overwriting the user's typing.
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/Toaster";
import { TradeBar } from "@/features/trade/TradeBar";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { NETWORK_ERROR } from "@/lib/api/client";
import type { PriceRow, TradeResult } from "@/lib/api/types";
import { marketStore } from "@/lib/market/marketStore";
import { _resetSelectionForTests, selectTicker } from "@/lib/ui/selectionStore";
import { _resetToastsForTests, toastStore } from "@/lib/ui/toastStore";
import { QTY_DECIMALS_ERROR, QTY_MISSING_ERROR, TICKER_ERROR } from "@/lib/validation";
import { type MockCall, type MockRoute, mockApi } from "@/testing/mockApi";

const TRADE = "POST /api/portfolio/trade";

function fill(over: Partial<TradeResult> = {}): TradeResult {
  return {
    ticker: "AAPL",
    side: "buy",
    quantity: 10,
    price: 190,
    executed_at: "2026-12-15T15:30:00Z",
    cash_balance: 8100,
    ...over,
  };
}

function setup(trade: MockRoute = { status: 200, body: fill() }) {
  return mockApi({
    [TRADE]: trade,
    "GET /api/portfolio": {
      status: 200,
      body: { cash_balance: 8100, total_value: 10000, unrealized_pnl: 0, positions: [] },
    },
    "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
  });
}

/** Hold trade responses until the returned release function is called. */
function holdTrades() {
  const inner = globalThis.fetch;
  let release!: () => void;
  const opened = new Promise<void>((r) => (release = r));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    // The stub records the call at once; only the response is held back.
    const response = await inner(input, init);
    if ((init?.method ?? "GET") === "POST" && url.endsWith("/api/portfolio/trade")) await opened;
    return response;
  });
  return () =>
    act(async () => {
      release();
      // Let the response, the refetches and the state updates settle.
      await new Promise((r) => setTimeout(r, 0));
    });
}

const tradesSent = (api: { calls: MockCall[] }) =>
  api.calls.filter((c) => `${c.method} ${c.path}` === TRADE);

const tickerInput = () => screen.getByTestId("trade-ticker") as HTMLInputElement;
const qtyInput = () => screen.getByTestId("trade-quantity") as HTMLInputElement;
const buy = () => screen.getByTestId("trade-buy");
const sell = () => screen.getByTestId("trade-sell");
const message = () => screen.getByTestId("trade-message");

function renderBar() {
  return render(
    <>
      <TradeBar />
      <Toaster />
    </>,
  );
}

describe("TradeBar", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetSelectionForTests();
    _resetToastsForTests();
  });

  describe("fields and labels", () => {
    it("shows placeholders and plain Buy / Sell labels when empty", () => {
      setup();
      renderBar();
      expect(tickerInput()).toHaveAttribute("placeholder", "AAPL");
      expect(qtyInput()).toHaveAttribute("placeholder", "Qty");
      expect(qtyInput()).toHaveAttribute("inputmode", "decimal");
      expect(tickerInput()).toHaveAccessibleName("Ticker");
      expect(qtyInput()).toHaveAccessibleName("Quantity");
      expect(buy()).toHaveTextContent(/^Buy$/);
      expect(sell()).toHaveTextContent(/^Sell$/);
      expect(screen.getByRole("region", { name: "Trade" })).toBeInTheDocument();
      expect(document.querySelector("form")).toBeNull();
    });

    it("uppercases the ticker and names it on the buttons once it is valid", async () => {
      setup();
      renderBar();
      await userEvent.type(tickerInput(), "aapl");
      expect(tickerInput()).toHaveValue("AAPL");
      expect(buy()).toHaveTextContent(/^Buy AAPL$/);
      expect(sell()).toHaveTextContent(/^Sell AAPL$/);
      await userEvent.type(tickerInput(), "1");
      expect(buy()).toHaveTextContent(/^Buy$/);
    });
  });

  describe("validation on click", () => {
    it("rejects an empty quantity inline and sends nothing", async () => {
      const api = setup();
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(QTY_MISSING_ERROR);
      expect(message()).toHaveTextContent("Enter a quantity greater than 0.");
      expect(message()).toHaveAttribute("role", "alert");
      expect(message()).toHaveAttribute("title", QTY_MISSING_ERROR);
      expect(qtyInput()).toHaveAttribute("aria-invalid", "true");
      expect(tickerInput()).not.toHaveAttribute("aria-invalid");
      expect(tradesSent(api)).toHaveLength(0);
    });

    it("rejects more than 4 decimal places", async () => {
      const api = setup();
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "1.23456");
      await userEvent.click(sell());
      expect(message()).toHaveTextContent("Use at most 4 decimal places.");
      expect(message()).toHaveTextContent(QTY_DECIMALS_ERROR);
      expect(qtyInput()).toHaveAttribute("aria-invalid", "true");
      expect(tradesSent(api)).toHaveLength(0);
    });

    it("rejects an invalid or empty ticker before checking the quantity", async () => {
      const api = setup();
      renderBar();
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(TICKER_ERROR);
      expect(tickerInput()).toHaveAttribute("aria-invalid", "true");

      await userEvent.type(tickerInput(), "AAPL12");
      await userEvent.type(qtyInput(), "1");
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(TICKER_ERROR);
      expect(tickerInput()).toHaveAttribute("aria-invalid", "true");
      expect(qtyInput()).not.toHaveAttribute("aria-invalid");
      expect(tradesSent(api)).toHaveLength(0);
    });

    it("clears the message and aria-invalid when either field changes", async () => {
      setup();
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(QTY_MISSING_ERROR);
      await userEvent.type(qtyInput(), "1");
      expect(message()).toBeEmptyDOMElement();
      expect(message()).not.toHaveAttribute("role");
      expect(qtyInput()).not.toHaveAttribute("aria-invalid");
    });
  });

  describe("prohibition 1: no keyboard trades", () => {
    it("sends nothing when Enter is pressed in either field", async () => {
      const api = setup();
      renderBar();
      await userEvent.type(tickerInput(), "AAPL{Enter}");
      await userEvent.type(qtyInput(), "10{Enter}");
      await userEvent.keyboard("{Enter}");
      expect(tradesSent(api)).toHaveLength(0);
      expect(toastStore.getState().toasts).toHaveLength(0);
      expect(qtyInput()).toHaveValue("10");
    });
  });

  describe("submitting", () => {
    it("sends one trade per click and confirms only after the server answers", async () => {
      const api = setup();
      const release = holdTrades();
      // The live price differs from the fill: the toast must show the server's price.
      const live: PriceRow = {
        ticker: "AAPL",
        price: 192.5,
        previous_price: 192.5,
        reference_price: 190,
        direction: "flat",
        timestamp: "2026-12-15T15:30:00Z",
      };
      act(() => marketStore.setState({ prices: { AAPL: live } }));
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "10");
      await userEvent.dblClick(buy());

      // In flight: one request, both buttons disabled, progressive label, read-only inputs.
      expect(tradesSent(api)).toHaveLength(1);
      expect(tradesSent(api)[0].body).toEqual({ ticker: "AAPL", side: "buy", quantity: 10 });
      expect(typeof (tradesSent(api)[0].body as { quantity: unknown }).quantity).toBe("number");
      expect(buy()).toHaveTextContent(/^Buying…$/);
      expect(buy()).toBeDisabled();
      expect(sell()).toBeDisabled();
      expect(sell()).toHaveTextContent(/^Sell AAPL$/);
      expect(tickerInput()).toHaveAttribute("readonly");
      expect(qtyInput()).toHaveAttribute("readonly");

      // Prohibition 2: nothing looks filled before the 2xx.
      expect(screen.queryByTestId("toast")).toBeNull();
      expect(qtyInput()).toHaveValue("10");

      await release();

      expect(screen.getByTestId("toast")).toHaveTextContent("Bought 10 AAPL at $190.00");
      expect(qtyInput()).toHaveValue("");
      expect(tickerInput()).toHaveValue("AAPL");
      expect(message()).toBeEmptyDOMElement();
      expect(buy()).toBeEnabled();
      expect(buy()).toHaveTextContent(/^Buy AAPL$/);
      expect(tickerInput()).not.toHaveAttribute("readonly");
      // The action refetched portfolio and history after the fill.
      const paths = api.calls.map((c) => `${c.method} ${c.path}`);
      expect(paths).toContain("GET /api/portfolio");
      expect(paths).toContain("GET /api/portfolio/history");

      // A second click without retyping fails validation instead of repeating the order.
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(QTY_MISSING_ERROR);
      expect(tradesSent(api)).toHaveLength(1);
    });

    it("sends one trade for two clicks in the same frame, before React re-renders", async () => {
      const api = setup();
      const release = holdTrades();
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "10");
      // Both clicks land before the disabled state renders: only the ref guard stops the second.
      act(() => {
        fireEvent.click(buy());
        fireEvent.click(sell());
      });
      expect(tradesSent(api)).toHaveLength(1);
      expect(tradesSent(api)[0].body).toEqual({ ticker: "AAPL", side: "buy", quantity: 10 });
      await release();
      expect(screen.getAllByTestId("toast")).toHaveLength(1);
    });

    it("confirms a sell with the server's quantity and price", async () => {
      setup({ status: 200, body: fill({ side: "sell", quantity: 5, price: 192.5 }) });
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "5");
      await userEvent.click(sell());
      expect(await screen.findByTestId("toast")).toHaveTextContent("Sold 5 AAPL at $192.50");
    });

    it("shows a rejected trade's detail verbatim, with no toast, until a field changes", async () => {
      const api = setup({ status: 400, body: { detail: "Insufficient cash" } });
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "1000");
      await userEvent.click(buy());

      const alert = await screen.findByRole("alert");
      expect(alert).toBe(message());
      expect(alert).toHaveTextContent(/^Insufficient cash$/);
      expect(alert).toHaveAttribute("title", "Insufficient cash");
      expect(alert.querySelector(".truncate")).toHaveTextContent("Insufficient cash");
      expect(screen.queryByTestId("toast")).toBeNull();
      expect(qtyInput()).toHaveValue("1000");
      expect(buy()).toBeEnabled();
      // A rejected trade refetches nothing.
      expect(api.calls.map((c) => c.method)).toEqual(["POST"]);

      await userEvent.type(qtyInput(), "0");
      expect(message()).toBeEmptyDOMElement();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows the network message when the request never gets a response", async () => {
      vi.stubGlobal("fetch", async () => {
        throw new TypeError("Failed to fetch");
      });
      renderBar();
      await userEvent.type(tickerInput(), "AAPL");
      await userEvent.type(qtyInput(), "1");
      await userEvent.click(buy());
      expect(await screen.findByRole("alert")).toHaveTextContent(NETWORK_ERROR);
    });
  });

  describe("prefill from selection", () => {
    it("prefills an untouched field from an explicit selection and clears the message", async () => {
      setup();
      renderBar();
      await userEvent.click(buy());
      expect(message()).toHaveTextContent(TICKER_ERROR);
      act(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        selectTicker("MSFT");
      });
      expect(tickerInput()).toHaveValue("MSFT");
      expect(buy()).toHaveTextContent(/^Buy MSFT$/);
      expect(message()).toBeEmptyDOMElement();
      // Each later selection prefills again.
      act(() => selectTicker("NVDA"));
      expect(tickerInput()).toHaveValue("NVDA");
    });

    it("ignores a selection while the ticker field has focus", () => {
      setup();
      renderBar();
      act(() => tickerInput().focus());
      act(() => selectTicker("MSFT"));
      expect(tickerInput()).toHaveValue("");
    });

    it("ignores a selection after the user edited the field", async () => {
      setup();
      renderBar();
      await userEvent.type(tickerInput(), "TS");
      act(() => {
        tickerInput().blur();
        selectTicker("MSFT");
      });
      expect(tickerInput()).toHaveValue("TS");
    });

    it("ignores a selection while a trade is in flight", async () => {
      setup();
      const release = holdTrades();
      renderBar();
      act(() => selectTicker("AAPL"));
      await userEvent.type(qtyInput(), "10");
      await userEvent.click(buy());
      act(() => selectTicker("MSFT"));
      expect(tickerInput()).toHaveValue("AAPL");
      await release();
      expect(screen.getByTestId("toast")).toHaveTextContent("Bought 10 AAPL at $190.00");
      expect(tickerInput()).toHaveValue("AAPL");
    });
  });
});
