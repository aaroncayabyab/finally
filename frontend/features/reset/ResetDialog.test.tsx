// frontend/features/reset/ResetDialog.test.tsx
// The confirmed account reset (UI-06) on the whole Workstation: only the explicit confirm sends
// POST /api/portfolio/reset (prohibition, T-02-24), one request per confirm, the in-flight lock,
// the inline failure, and every panel showing the fresh state afterwards with price series kept.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests, refreshPortfolio } from "@/lib/account/accountStore";
import type { Portfolio } from "@/lib/api/types";
import { _resetChatForTests } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { FakeEventSource } from "@/testing/fakeEventSource";
import { type MockCall, type MockResponse, mockApi } from "@/testing/mockApi";

const RESET = "POST /api/portfolio/reset";
const DEFAULT_ORDER = ["AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"];
const T0 = Date.parse("2026-12-15T15:30:00.000Z");

const TRADED: Portfolio = {
  cash_balance: 8100,
  total_value: 10025,
  unrealized_pnl: 25,
  positions: [
    {
      ticker: "AAPL",
      quantity: 10,
      avg_cost: 190,
      current_price: 192.5,
      market_value: 1925,
      unrealized_pnl: 25,
      unrealized_pnl_percent: 1.32,
    },
  ],
};

const FRESH: Portfolio = {
  cash_balance: 10000,
  total_value: 10000,
  unrealized_pnl: 0,
  positions: [],
};

const entry = (ticker: string) => ({
  ticker,
  price: 100,
  previous_price: 100,
  reference_price: 100,
});

/** A server whose state flips to the seeded account when the reset route answers 200. */
function server(resetRoute: MockResponse = { status: 200, body: FRESH }) {
  let isReset = false;
  const api = mockApi({
    "GET /api/watchlist": () => ({
      status: 200,
      body: {
        tickers: (isReset ? DEFAULT_ORDER : ["PYPL", "NVDA", "AAPL"]).map(entry),
      },
    }),
    "GET /api/portfolio": () => ({ status: 200, body: isReset ? FRESH : TRADED }),
    "GET /api/portfolio/history": () => ({
      status: 200,
      body: {
        snapshots: isReset
          ? [{ total_value: 10000, recorded_at: "2026-12-15T15:31:00Z" }]
          : [
              { total_value: 10000, recorded_at: "2026-12-15T15:00:00Z" },
              { total_value: 10025, recorded_at: "2026-12-15T15:30:00Z" },
            ],
      },
    }),
    "GET /api/chat": { status: 200, body: { messages: [] } },
    [RESET]: () => {
      if (resetRoute.status < 300) isReset = true;
      return resetRoute;
    },
  });
  return api;
}

/** Hold the responses of `route` ("METHOD /path") until the returned release is called. */
function hold(route: string, times = Infinity) {
  const inner = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let held = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url, "http://x").pathname}`;
    // The stub records the call (and computes its answer) at once; only delivery is held.
    const response = await inner(input, init);
    if (key === route && held < times) {
      held += 1;
      await gate;
    }
    return response;
  });
  return () =>
    act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
    });
}

const resetsSent = (calls: MockCall[]) => calls.filter((c) => `${c.method} ${c.path}` === RESET);

function sseRow(ticker: string, price: number, t: number) {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp: new Date(t).toISOString(),
  };
}

/** Open the stream and deliver one full-state event for every ticker either list mentions. */
function stream(step = 0) {
  const tickers = [...new Set(["PYPL", ...DEFAULT_ORDER])];
  act(() => {
    const source = FakeEventSource.latest();
    if (source.readyState !== 1) source.emitOpen();
    source.emitMessage({
      prices: tickers.map((t) =>
        sseRow(t, (t === "AAPL" ? 192.5 : 100) + step, T0 + step * 500),
      ),
    });
  });
}

async function renderTraded() {
  render(<Workstation />);
  stream(0);
  stream(1);
  await screen.findByTestId("position-row-AAPL");
  await screen.findByTestId("watchlist-row-PYPL");
}

const dialog = () => screen.getByTestId("reset-dialog");
const confirmButton = () => screen.getByTestId("reset-confirm");
const cancelButton = () => screen.getByTestId("reset-cancel");
const pressEsc = () => {
  const cancel = new Event("cancel", { cancelable: true });
  fireEvent(dialog(), cancel);
};

const watchlistOrder = () =>
  Array.from(
    screen
      .getByTestId("watchlist")
      .querySelectorAll<HTMLElement>('[data-testid^="watchlist-row-"]'),
  ).map((el) => el.dataset.testid?.replace("watchlist-row-", ""));

describe("ResetDialog", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetSelectionForTests();
    _resetToastsForTests();
  });

  it("opens from the header with the spec copy and focus on Keep my account", async () => {
    const api = server();
    await renderTraded();
    expect(dialog()).not.toHaveAttribute("open");

    await userEvent.click(screen.getByTestId("reset-button"));

    expect(dialog()).toHaveAttribute("open");
    const modal = screen.getByRole("dialog", { name: "Reset your account?" });
    expect(modal).toHaveTextContent(
      "This erases all positions, trade history, portfolio history and chat, then restores " +
        "$10,000 in cash and the default watchlist. Live prices keep streaming.",
    );
    expect(cancelButton()).toHaveTextContent("Keep my account");
    expect(confirmButton()).toHaveTextContent("Reset account");
    expect(confirmButton()).toHaveAttribute("data-variant", "destructive");
    expect(cancelButton()).toHaveFocus();
    expect(resetsSent(api.calls)).toHaveLength(0);
  });

  it("closes on Esc without sending a reset", async () => {
    const api = server();
    await renderTraded();
    await userEvent.click(screen.getByTestId("reset-button"));

    pressEsc();

    expect(dialog()).not.toHaveAttribute("open");
    expect(resetsSent(api.calls)).toHaveLength(0);
    expect(screen.getByTestId("position-row-AAPL")).toBeInTheDocument();
  });

  it("closes on Keep my account without sending a reset and returns focus to the trigger", async () => {
    const api = server();
    await renderTraded();
    const trigger = screen.getByTestId("reset-button");
    await userEvent.click(trigger);

    await userEvent.click(cancelButton());

    expect(dialog()).not.toHaveAttribute("open");
    expect(trigger).toHaveFocus();
    expect(resetsSent(api.calls)).toHaveLength(0);
  });

  it("sends one reset on a double click, locks the dialog while pending and ignores Esc", async () => {
    const api = server();
    await renderTraded();
    const release = hold(RESET);
    await userEvent.click(screen.getByTestId("reset-button"));

    // Two clicks in one frame, before React can disable the button.
    act(() => {
      confirmButton().click();
      confirmButton().click();
    });
    await userEvent.dblClick(confirmButton());

    await waitFor(() => expect(resetsSent(api.calls)).toHaveLength(1));
    expect(confirmButton()).toHaveTextContent("Resetting…");
    expect(confirmButton()).toBeDisabled();
    expect(cancelButton()).toBeDisabled();
    pressEsc();
    expect(dialog()).toHaveAttribute("open");

    await release();
    await waitFor(() => expect(dialog()).not.toHaveAttribute("open"));
    expect(resetsSent(api.calls)).toHaveLength(1);
  });

  it("closes, toasts and leaves every panel fresh after a successful reset", async () => {
    server();
    await renderTraded();
    await userEvent.click(screen.getByTestId("watchlist-row-PYPL"));
    expect(selectionStore.getState().selected).toBe("PYPL");
    const aaplSeries = marketStore.getState().series.AAPL;
    expect(aaplSeries).toHaveLength(2);
    const trigger = screen.getByTestId("reset-button");
    await userEvent.click(trigger);

    await userEvent.click(confirmButton());

    await waitFor(() => expect(dialog()).not.toHaveAttribute("open"));
    expect(trigger).toHaveFocus();
    expect(screen.getByTestId("toast")).toHaveTextContent("Account reset to $10,000");

    const header = within(screen.getByRole("banner"));
    expect(header.getByTestId("header-total")).toHaveTextContent("$10,000.00");
    expect(header.getByTestId("header-cash")).toHaveTextContent("$10,000.00");
    expect(header.getByTestId("header-pnl")).toHaveTextContent("$0.00");
    expect(header.getByTestId("header-pnl")).toHaveTextContent("0.00%");
    expect(screen.getByTestId("positions-table")).toHaveTextContent("No positions yet");
    expect(screen.getByTestId("heatmap")).toHaveTextContent("Nothing to map yet");
    await waitFor(() => expect(watchlistOrder()).toEqual(DEFAULT_ORDER));
    await waitFor(() =>
      expect(screen.getByTestId("pnl-chart")).toHaveTextContent("History builds every minute."),
    );
    // PYPL is gone, so the selection moves to the first row of the new watchlist.
    await waitFor(() => expect(selectionStore.getState().selected).toBe("AAPL"));
    // Live price series are kept across the reset.
    expect(marketStore.getState().series.AAPL).toBe(aaplSeries);
  });

  it("keeps the reset portfolio when an older portfolio refetch lands after it", async () => {
    server();
    await renderTraded();
    const release = hold("GET /api/portfolio", 1);
    // A trade's refetch, started before the reset (it will answer with the traded portfolio).
    let stale!: Promise<void>;
    act(() => {
      stale = refreshPortfolio();
    });
    await userEvent.click(screen.getByTestId("reset-button"));
    await userEvent.click(confirmButton());
    await waitFor(() => expect(dialog()).not.toHaveAttribute("open"));
    expect(screen.getByTestId("positions-table")).toHaveTextContent("No positions yet");

    await release();
    await act(() => stale);

    expect(screen.getByTestId("positions-table")).toHaveTextContent("No positions yet");
    expect(screen.queryByTestId("position-row-AAPL")).toBeNull();
    expect(within(screen.getByRole("banner")).getByTestId("header-cash")).toHaveTextContent(
      "$10,000.00",
    );
  });

  it("keeps the dialog open with the failure copy when the reset fails", async () => {
    const api = server({ status: 500, body: { detail: "boom" } });
    await renderTraded();
    await userEvent.click(screen.getByTestId("reset-button"));

    await userEvent.click(confirmButton());

    const alert = await within(dialog()).findByRole("alert");
    expect(alert).toHaveTextContent("Reset failed. Your account was not changed. Try again.");
    expect(dialog()).toHaveAttribute("open");
    expect(confirmButton()).toHaveTextContent("Reset account");
    expect(confirmButton()).toBeEnabled();
    expect(resetsSent(api.calls)).toHaveLength(1);
    expect(screen.getByTestId("position-row-AAPL")).toBeInTheDocument();
    expect(screen.queryByTestId("toast")).toBeNull();

    // Reopening starts clean.
    await userEvent.click(cancelButton());
    await userEvent.click(screen.getByTestId("reset-button"));
    expect(within(dialog()).queryByRole("alert")).toBeNull();
  });
});
