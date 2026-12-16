// frontend/features/resilience.test.tsx
// Stream failure and recovery on the whole Workstation (UI-05, 02-UI-SPEC "Connection
// status"): the pill walks Connecting… → Live → Reconnecting… → Offline · retrying → Live,
// prices dim and flashes pause while the stream is down, the app reconnects by itself without remounting or
// refetching, the reconnect snapshot does not flash, and trading stays enabled throughout.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { _resetChatForTests } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { FakeEventSource } from "@/testing/fakeEventSource";
import { type MockCall, mockApi } from "@/testing/mockApi";

const TICKERS = ["AAPL", "NVDA", "MSFT"];
const T0 = Date.parse("2026-12-15T15:30:00.000Z");

function server() {
  return mockApi({
    "GET /api/watchlist": {
      status: 200,
      body: {
        tickers: TICKERS.map((ticker) => ({
          ticker,
          price: 100,
          previous_price: 100,
          reference_price: 100,
        })),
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

let step = 0;
/** One full-state event with every ticker at `price` (the backend sends all tickers per tick). */
function emitPrices(source: FakeEventSource, price: number) {
  step += 1;
  act(() =>
    source.emitMessage({
      prices: TICKERS.map((ticker) => ({
        ticker,
        price,
        previous_price: price,
        reference_price: 100,
        direction: "flat",
        timestamp: new Date(T0 + step * 500).toISOString(),
      })),
    }),
  );
}

/** Let pending fetches and their state updates settle under fake timers. */
async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

const pill = () => screen.getByTestId("connection-status");
const priceCells = () => TICKERS.map((t) => screen.getByTestId(`price-${t}`));
const flashing = () =>
  priceCells().filter(
    (el) => el.classList.contains("flash-up") || el.classList.contains("flash-down"),
  );
/** jsdom runs no animations: end every flash by hand, as the browser would after 500 ms. */
const endFlashes = () => priceCells().forEach((el) => fireEvent.animationEnd(el));
const watchlistGets = (calls: MockCall[]) =>
  calls.filter((c) => c.method === "GET" && c.path === "/api/watchlist");

describe("price stream resilience", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    step = 0;
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetSelectionForTests();
    _resetToastsForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recovers from a stream failure by itself, with no reload and no reconnect flash", async () => {
    const api = server();
    render(<Workstation />);
    await settle();

    // Before the first open: connecting, warn dot, price skeletons.
    expect(pill()).toHaveAttribute("data-state", "connecting");
    expect(pill()).toHaveTextContent("Connecting…");
    expect(pill().querySelector(".bg-warn")).not.toBeNull();
    const row = screen.getByTestId("watchlist-row-AAPL");
    expect(row.querySelector("[data-skeleton]")).not.toBeNull();
    expect(screen.queryByTestId("price-AAPL")).toBeNull();
    expect(screen.getByTestId("trade-buy")).toBeEnabled();

    // Open and first event: Live, prices render at full opacity.
    const first = FakeEventSource.latest();
    act(() => first.emitOpen());
    emitPrices(first, 190);
    expect(pill()).toHaveAttribute("data-state", "connected");
    expect(pill()).toHaveTextContent("Live");
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$190.00");
    for (const cell of priceCells()) expect(cell).not.toHaveClass("opacity-60");

    const watchlistNode = screen.getByTestId("watchlist");
    const getsBefore = watchlistGets(api.calls).length;

    // The browser retries by itself: Reconnecting…, prices dimmed.
    act(() => first.emitError(0));
    expect(pill()).toHaveAttribute("data-state", "reconnecting");
    expect(pill()).toHaveTextContent("Reconnecting…");
    for (const cell of priceCells()) expect(cell).toHaveClass("opacity-60");
    expect(screen.getByTestId("trade-buy")).toBeEnabled();

    // The browser gives up: Offline · retrying, our own backoff starts at 1 s.
    act(() => first.emitError(2));
    expect(pill()).toHaveAttribute("data-state", "disconnected");
    expect(pill()).toHaveTextContent("Offline · retrying");
    expect(first.closed).toBe(true);
    for (const cell of priceCells()) expect(cell).toHaveClass("opacity-60");
    expect(screen.getByTestId("trade-buy")).toBeEnabled();

    act(() => vi.advanceTimersByTime(999));
    expect(FakeEventSource.instances).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(2);
    const second = FakeEventSource.latest();
    expect(second).not.toBe(first);

    // Reconnect: the snapshot carries changed prices but nothing flashes.
    endFlashes();
    act(() => second.emitOpen());
    emitPrices(second, 195);
    expect(pill()).toHaveAttribute("data-state", "connected");
    expect(pill()).toHaveTextContent("Live");
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$195.00");
    expect(flashing()).toHaveLength(0);
    for (const cell of priceCells()) expect(cell).not.toHaveClass("opacity-60");

    // The next real tick flashes again.
    emitPrices(second, 196);
    expect(screen.getByTestId("price-AAPL")).toHaveClass("flash-up");

    // No remount and no refetch: the same panel node, the same single watchlist GET.
    expect(screen.getByTestId("watchlist")).toBe(watchlistNode);
    await settle();
    expect(watchlistGets(api.calls)).toHaveLength(getsBefore);
  });

  it("pauses flashes while the stream is down", async () => {
    server();
    render(<Workstation />);
    await settle();
    const source = FakeEventSource.latest();
    act(() => source.emitOpen());
    emitPrices(source, 190);

    act(() => source.emitError(0));
    emitPrices(source, 191); // a late event while the browser reconnects
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$191.00");
    expect(flashing()).toHaveLength(0);
  });

  it("resets the backoff after a successful open", async () => {
    server();
    render(<Workstation />);
    await settle();
    const first = FakeEventSource.latest();
    act(() => first.emitOpen());
    emitPrices(first, 190);

    // Two failed reconnects grow the delay to 2 s.
    act(() => first.emitError(2));
    act(() => vi.advanceTimersByTime(1000));
    act(() => FakeEventSource.latest().emitError(2));
    act(() => vi.advanceTimersByTime(1999));
    expect(FakeEventSource.instances).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(3);

    // A successful open resets it: the next failure waits 1 s again.
    const third = FakeEventSource.latest();
    act(() => third.emitOpen());
    emitPrices(third, 191);
    act(() => third.emitError(2));
    expect(pill()).toHaveTextContent("Offline · retrying");
    act(() => vi.advanceTimersByTime(999));
    expect(FakeEventSource.instances).toHaveLength(3);
    act(() => vi.advanceTimersByTime(1));
    expect(FakeEventSource.instances).toHaveLength(4);
    expect(screen.getByTestId("trade-buy")).toBeEnabled();
    expect(screen.getByTestId("trade-sell")).toBeEnabled();
  });
});
