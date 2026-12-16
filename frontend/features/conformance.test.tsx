// frontend/features/conformance.test.tsx
// Phase-wide conformance sweep on the whole Workstation (UI-07, 02-UI-SPEC "Loading States",
// "Copywriting Contract", "UI Considerations"): every panel's loading, error and empty state,
// the in-flight buttons, the live regions (only the status pill, toasts, inline errors, the
// polite chat log, the 503 compact bar and inline chat send errors; never a streaming price,
// which would announce twice a second; 03-UI-SPEC "Amendments" item 3) and selection sync
// across panels.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import type { Portfolio, Position } from "@/lib/api/types";
import { _resetChatLayoutForTests } from "@/lib/chat/chatLayoutStore";
import { _resetChatForTests } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { heatLayoutStore } from "@/lib/portfolio/heatmap";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { FakeEventSource } from "@/testing/fakeEventSource";
import { desktop, stubMatchMedia } from "@/testing/media";
import { type MockRoute, mockApi } from "@/testing/mockApi";

const T0 = Date.parse("2026-12-15T15:30:00.000Z");
const PRICES: Record<string, number> = { AAPL: 192.5, MSFT: 420, NVDA: 500 };

const PORTFOLIO_ERROR =
  "Couldn't load your portfolio. Check that the server is running, then retry.";
const WATCHLIST_ERROR =
  "Couldn't load your watchlist. Check that the server is running, then retry.";
const HISTORY_ERROR = "Couldn't load portfolio history. Retry, or wait for the next update.";

function position(ticker: string, quantity: number, avg_cost: number): Position {
  const price = PRICES[ticker];
  return {
    ticker,
    quantity,
    avg_cost,
    current_price: price,
    market_value: price * quantity,
    unrealized_pnl: (price - avg_cost) * quantity,
    unrealized_pnl_percent: ((price - avg_cost) / avg_cost) * 100,
  };
}

const HELD: Portfolio = {
  cash_balance: 2000,
  total_value: null,
  unrealized_pnl: null,
  positions: [position("AAPL", 10, 190), position("MSFT", 5, 430)],
};
const EMPTY: Portfolio = {
  cash_balance: 10000,
  total_value: 10000,
  unrealized_pnl: 0,
  positions: [],
};

const watchlistBody = (tickers: string[]) => ({
  tickers: tickers.map((ticker) => ({
    ticker,
    price: PRICES[ticker] ?? 100,
    previous_price: PRICES[ticker] ?? 100,
    reference_price: PRICES[ticker] ?? 100,
  })),
});

function server(over: Record<string, MockRoute> = {}) {
  return mockApi({
    "GET /api/watchlist": { status: 200, body: watchlistBody(["AAPL", "MSFT", "NVDA"]) },
    "GET /api/portfolio": { status: 200, body: HELD },
    "GET /api/portfolio/history": {
      status: 200,
      body: {
        snapshots: [
          { total_value: 10000, recorded_at: "2026-12-15T15:00:00Z" },
          { total_value: 10025, recorded_at: "2026-12-15T15:30:00Z" },
        ],
      },
    },
    "GET /api/chat": { status: 200, body: { messages: [] } },
    ...over,
  });
}

/** Hold every POST response until the returned release is called (the request is recorded). */
function holdPosts() {
  const inner = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await inner(input, init);
    if ((init?.method ?? "GET").toUpperCase() === "POST") await gate;
    return response;
  });
  return () =>
    act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
    });
}

/** Open the stream and deliver one full-state event. */
function stream() {
  act(() => {
    const source = FakeEventSource.latest();
    source.emitOpen();
    source.emitMessage({
      prices: Object.entries(PRICES).map(([ticker, price]) => ({
        ticker,
        price,
        previous_price: price,
        reference_price: price,
        direction: "flat",
        timestamp: new Date(T0).toISOString(),
      })),
    });
  });
}

/** Reports a plot size, which the heatmap's useElementSize reads from the observer entry. */
class SizedResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    const entry = { target, contentRect: { width: 600, height: 240 } };
    this.callback([entry as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

const LIVE = '[aria-live], [role="status"], [role="alert"]';

/** The live regions Phase 2 introduced, by test id (the reset dialog's alert has none). */
const PHASE2_REGIONS = ["connection-status", "toast", "trade-message", "watchlist-add-error"];

const CHAT_503 =
  "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. " +
  "Everything else works without it.";

/** A buy that fills, a sell that fails, and a reset that fails: every Phase 2 announcement. */
const ANNOUNCING_ROUTES: Record<string, MockRoute> = {
  "POST /api/portfolio/trade": (body) =>
    (body as { side: string }).side === "buy"
      ? {
          status: 200,
          body: {
            ticker: "AAPL",
            side: "buy",
            quantity: 1,
            price: 192.5,
            executed_at: "2026-12-15T15:30:00Z",
            cash_balance: 1807.5,
          },
        }
      : { status: 400, body: { detail: "Insufficient shares" } },
  "POST /api/portfolio/reset": { status: 500, body: { detail: "boom" } },
};

/**
 * Produce every Phase 2 announcement at once: a toast and three inline errors (trade, add
 * ticker, reset). Returns the reset dialog's alert, which has no test id.
 */
async function announcePhase2(): Promise<HTMLElement> {
  await userEvent.type(screen.getByTestId("trade-ticker"), "AAPL");
  await userEvent.type(screen.getByTestId("trade-quantity"), "1");
  await userEvent.click(screen.getByTestId("trade-buy"));
  await screen.findByTestId("toast");
  await userEvent.clear(screen.getByTestId("trade-quantity"));
  await userEvent.type(screen.getByTestId("trade-quantity"), "999");
  await userEvent.click(screen.getByTestId("trade-sell"));
  await waitFor(() =>
    expect(screen.getByTestId("trade-message")).toHaveTextContent("Insufficient shares"),
  );
  await userEvent.type(screen.getByTestId("watchlist-add-input"), "12");
  await userEvent.click(screen.getByTestId("watchlist-add-submit"));
  await screen.findByTestId("watchlist-add-error");
  await userEvent.click(screen.getByTestId("reset-button"));
  await userEvent.click(screen.getByTestId("reset-confirm"));
  return within(screen.getByTestId("reset-dialog")).findByRole("alert");
}

/** Every live region in the document, named by test id ("reset-error" for the reset alert). */
function liveRegionKinds(resetError: HTMLElement): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>(LIVE)).map((el) =>
    el === resetError ? "reset-error" : (el.dataset.testid ?? el.outerHTML.slice(0, 80)),
  );
}

/** Streaming prices are never inside a live region (they would announce twice a second). */
function expectNoPriceAnnounced(): void {
  const prices = document.querySelectorAll<HTMLElement>('[data-testid^="price-"]');
  expect(prices.length).toBeGreaterThan(0);
  for (const price of prices) expect(price.closest(LIVE)).toBeNull();
}

const panel = (testId: string) => screen.getByTestId(testId);
const skeletonsIn = (el: HTMLElement) => el.querySelectorAll("[data-skeleton]").length;

describe("phase conformance", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    heatLayoutStore.setState(heatLayoutStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetSelectionForTests();
    _resetToastsForTests();
    _resetChatLayoutForTests();
  });

  it("shows skeletons in every data panel and the header while loading, not the trade bar", () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    render(<Workstation />);

    for (const id of ["watchlist", "positions-table", "heatmap", "pnl-chart"]) {
      expect(skeletonsIn(panel(id)), id).toBeGreaterThan(0);
    }
    expect(skeletonsIn(screen.getByRole("banner"))).toBe(3);
    expect(skeletonsIn(screen.getByRole("region", { name: "Trade" }))).toBe(0);
    expect(screen.getByTestId("connection-status")).toHaveTextContent("Connecting…");
  });

  it("shows each panel's error copy with a Retry that refetches and recovers", async () => {
    let healthy = false;
    const boom = { status: 500, body: { detail: "boom" } };
    const api = server({
      "GET /api/watchlist": () =>
        healthy ? { status: 200, body: watchlistBody(["AAPL", "MSFT"]) } : boom,
      "GET /api/portfolio": () => (healthy ? { status: 200, body: HELD } : boom),
      "GET /api/portfolio/history": () =>
        healthy ? { status: 200, body: { snapshots: [] } } : boom,
    });
    render(<Workstation />);
    stream();

    const watchlist = within(panel("watchlist"));
    const positions = within(panel("positions-table"));
    const heatmap = within(panel("heatmap"));
    const pnl = within(panel("pnl-chart"));
    expect(await watchlist.findByText(WATCHLIST_ERROR)).toBeInTheDocument();
    expect(await positions.findByText(PORTFOLIO_ERROR)).toBeInTheDocument();
    expect(heatmap.getByText(PORTFOLIO_ERROR)).toBeInTheDocument();
    expect(await pnl.findByText(HISTORY_ERROR)).toBeInTheDocument();
    for (const scope of [watchlist, positions, heatmap, pnl]) {
      expect(scope.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    }
    // The server's detail is not shown in place of the panel copy.
    expect(screen.queryByText("boom")).toBeNull();

    healthy = true;
    const gets = (path: string) =>
      api.calls.filter((c) => c.method === "GET" && c.path === path).length;
    const before = {
      watchlist: gets("/api/watchlist"),
      portfolio: gets("/api/portfolio"),
      history: gets("/api/portfolio/history"),
    };

    await userEvent.click(watchlist.getByRole("button", { name: "Retry" }));
    expect(await watchlist.findByTestId("watchlist-row-AAPL")).toBeInTheDocument();
    expect(gets("/api/watchlist")).toBe(before.watchlist + 1);

    await userEvent.click(positions.getByRole("button", { name: "Retry" }));
    expect(await positions.findByTestId("position-row-MSFT")).toBeInTheDocument();
    expect(gets("/api/portfolio")).toBe(before.portfolio + 1);
    // The heatmap reads the same resource, so it recovers with it.
    await waitFor(() => expect(heatmap.queryByText(PORTFOLIO_ERROR)).toBeNull());

    await userEvent.click(pnl.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(pnl.queryByText(HISTORY_ERROR)).toBeNull());
    expect(gets("/api/portfolio/history")).toBe(before.history + 1);
    expect(pnl.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("shows each panel's empty state", async () => {
    server({
      "GET /api/watchlist": { status: 200, body: { tickers: [] } },
      "GET /api/portfolio": { status: 200, body: EMPTY },
      "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    });
    render(<Workstation />);
    stream();

    const watchlist = within(panel("watchlist"));
    expect(await watchlist.findByText("Your watchlist is empty")).toBeInTheDocument();
    expect(watchlist.getByText("Add a ticker above to start streaming its price.")).toBeVisible();
    expect(watchlist.getByTestId("watchlist-add-input")).toBeInTheDocument();
    await waitFor(() => expect(panel("main-chart")).toHaveTextContent("Nothing selected"));
    expect(panel("main-chart")).toHaveTextContent(
      "Add a ticker to the watchlist to see its chart.",
    );
    expect(await within(panel("positions-table")).findByText("No positions yet")).toBeVisible();
    expect(panel("heatmap")).toHaveTextContent("Nothing to map yet");
    await waitFor(() =>
      expect(panel("pnl-chart")).toHaveTextContent("History builds every minute."),
    );
  });

  it("shows the spinner and progressive label on the clicked button in flight", async () => {
    server({
      "POST /api/portfolio/trade": {
        status: 200,
        body: {
          ticker: "AAPL",
          side: "buy",
          quantity: 1,
          price: 192.5,
          executed_at: "2026-12-15T15:30:00Z",
          cash_balance: 1807.5,
        },
      },
      "POST /api/watchlist": { status: 200, body: watchlistBody(["PYPL"]).tickers[0] },
      "POST /api/portfolio/reset": { status: 200, body: EMPTY },
    });
    render(<Workstation />);
    stream();
    await screen.findByTestId("watchlist-row-AAPL");
    const release = holdPosts();

    // Trade: Buying… on Buy, Sell disabled.
    await userEvent.type(screen.getByTestId("trade-ticker"), "AAPL");
    await userEvent.type(screen.getByTestId("trade-quantity"), "1");
    await userEvent.click(screen.getByTestId("trade-buy"));
    expect(screen.getByTestId("trade-buy")).toHaveTextContent("Buying…");
    expect(screen.getByTestId("trade-buy")).toBeDisabled();
    expect(screen.getByTestId("trade-sell")).toBeDisabled();
    expect(screen.getByTestId("trade-buy").querySelector(".animate-spin")).not.toBeNull();

    // Add ticker: Adding….
    await userEvent.type(screen.getByTestId("watchlist-add-input"), "PYPL");
    await userEvent.click(screen.getByTestId("watchlist-add-submit"));
    expect(screen.getByTestId("watchlist-add-submit")).toHaveTextContent("Adding…");
    expect(screen.getByTestId("watchlist-add-submit")).toBeDisabled();

    // Reset confirm: Resetting…, Keep my account disabled.
    await userEvent.click(screen.getByTestId("reset-button"));
    await userEvent.click(screen.getByTestId("reset-confirm"));
    expect(screen.getByTestId("reset-confirm")).toHaveTextContent("Resetting…");
    expect(screen.getByTestId("reset-cancel")).toBeDisabled();

    await release();
    await waitFor(() => expect(screen.getByTestId("trade-buy")).not.toHaveTextContent("Buying…"));
    await waitFor(() =>
      expect(screen.getByTestId("watchlist-add-submit")).toHaveTextContent("Add ticker"),
    );
    await waitFor(() => expect(screen.getByTestId("reset-dialog")).not.toHaveAttribute("open"));
  });

  it("keeps aria-live to the status pill, toasts and inline errors, never a price", async () => {
    server(ANNOUNCING_ROUTES);
    render(<Workstation />);
    stream();
    await screen.findByTestId("position-row-AAPL");

    const resetError = await announcePhase2();

    const allowed = new Set([...PHASE2_REGIONS, "chat-log"]);
    const kinds = liveRegionKinds(resetError);
    for (const kind of kinds) {
      expect(allowed.has(kind) || kind === "reset-error", `unexpected live region: ${kind}`).toBe(
        true,
      );
    }
    expect(new Set(kinds)).toEqual(new Set([...allowed, "reset-error"]));
    expectNoPriceAnnounced();
  });

  it("adds only the chat log, a send error and the 503 bar on desktop after a 503", async () => {
    stubMatchMedia(desktop);
    server({
      ...ANNOUNCING_ROUTES,
      "GET /api/chat": {
        status: 200,
        body: {
          messages: [
            { role: "user", content: "hi", actions: null, created_at: "2026-12-15T15:00:00Z" },
            {
              role: "assistant",
              content: "Hello.",
              actions: { watchlist_changes: [], trades: [] },
              created_at: "2026-12-15T15:00:01Z",
            },
          ],
        },
      },
      "POST /api/chat": { status: 503, body: { detail: CHAT_503 } },
    });
    render(<Workstation />);
    stream();
    await screen.findByTestId("position-row-AAPL");

    // The docked conversation with history gets a 503: the failed bubble and the compact bar.
    await waitFor(() => expect(screen.getByTestId("chat-input")).toBeEnabled());
    await userEvent.type(screen.getByTestId("chat-input"), "buy 1 AAPL");
    await userEvent.click(screen.getByTestId("chat-send"));
    await screen.findByTestId("chat-unavailable");
    expect(screen.getByTestId("chat-error")).toHaveTextContent(CHAT_503);

    const resetError = await announcePhase2();

    const allowed = new Set([...PHASE2_REGIONS, "chat-log", "chat-error", "chat-unavailable"]);
    const kinds = liveRegionKinds(resetError);
    for (const kind of kinds) {
      expect(allowed.has(kind) || kind === "reset-error", `unexpected live region: ${kind}`).toBe(
        true,
      );
    }
    expect(new Set(kinds)).toEqual(new Set([...allowed, "reset-error"]));
    // The panel was visible, so the 503 added no toast: the one toast is the trade's.
    expect(screen.getAllByTestId("toast")).toHaveLength(1);
    expectNoPriceAnnounced();
  });

  it("syncs a selection from the positions table or the heatmap to every panel", async () => {
    vi.stubGlobal("ResizeObserver", SizedResizeObserver);
    server();
    render(<Workstation />);
    stream();
    await screen.findByTestId("position-row-MSFT");

    await userEvent.click(screen.getByTestId("position-row-MSFT"));
    expect(screen.getByTestId("watchlist-row-MSFT")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("data-selected", "false");
    expect(screen.getByTestId("main-chart")).toHaveAttribute("data-ticker", "MSFT");
    expect(screen.getByTestId("trade-ticker")).toHaveValue("MSFT");

    const tile = await screen.findByTestId("heatmap-tile-AAPL");
    fireEvent.click(tile);
    expect(screen.getByTestId("heatmap-tile-AAPL")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("heatmap-tile-MSFT")).toHaveAttribute("data-selected", "false");
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("main-chart")).toHaveAttribute("data-ticker", "AAPL");
    expect(screen.getByTestId("trade-ticker")).toHaveValue("AAPL");
  });
});
