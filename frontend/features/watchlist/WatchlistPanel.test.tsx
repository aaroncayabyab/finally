// frontend/features/watchlist/WatchlistPanel.test.tsx
// The finished watchlist: states, add and remove against the Phase 1 routes, selection
// (MKT-04) and per-ticker render isolation (UI-03).
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WatchlistPanel } from "@/features/watchlist/WatchlistPanel";
import {
  _resetAccountForTests,
  refreshPortfolio,
  refreshWatchlist,
} from "@/lib/account/accountStore";
import type { WatchlistEntry } from "@/lib/api/types";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests, connectPrices } from "@/lib/market/priceStream";
import { _resetHighlightsForTests, highlightTickers } from "@/lib/ui/highlightStore";
import { _resetSelectionForTests, selectionStore } from "@/lib/ui/selectionStore";
import { TICKER_ERROR } from "@/lib/validation";
import { FakeEventSource } from "@/testing/fakeEventSource";
import { type MockCall, type MockRoute, mockApi } from "@/testing/mockApi";

// Count renders per ticker through a stand-in that still subscribes to its own series.
const sparkRenders = vi.hoisted(() => new Map<string, number>());
vi.mock("@/components/Sparkline", async () => {
  const { memo } = await import("react");
  const { useSeries: useTickerSeries } = await import("@/lib/market/marketStore");
  const Sparkline = memo(function Sparkline({ ticker }: { ticker: string }) {
    const series = useTickerSeries(ticker);
    sparkRenders.set(ticker, (sparkRenders.get(ticker) ?? 0) + 1);
    return (
      <svg data-testid={`sparkline-${ticker}`} data-points={series?.length ?? 0}>
        {(series?.length ?? 0) < 2 ? <line /> : <path />}
      </svg>
    );
  });
  return { Sparkline };
});

const entry = (ticker: string, price: number | null = 100): WatchlistEntry => ({
  ticker,
  price,
  previous_price: price,
  reference_price: price,
});

const PORTFOLIO_EMPTY = { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] };

function portfolioHolding(ticker: string) {
  return {
    cash_balance: 9000,
    total_value: 10000,
    unrealized_pnl: 0,
    positions: [
      {
        ticker,
        quantity: 10,
        avg_cost: 100,
        current_price: 100,
        market_value: 1000,
        unrealized_pnl: 0,
        unrealized_pnl_percent: 0,
      },
    ],
  };
}

/** Routes keyed like mockApi; mutate `routes` in a test to change later responses. */
function setup(tickers: WatchlistEntry[], extra: Record<string, MockRoute> = {}) {
  const routes: Record<string, MockRoute> = {
    "GET /api/watchlist": { status: 200, body: { tickers } },
    "GET /api/portfolio": { status: 200, body: PORTFOLIO_EMPTY },
    ...extra,
  };
  const api = mockApi(routes);
  return { routes, api };
}

/** Hold matching requests until `release()` is called. */
function gate(match: (method: string, path: string) => boolean) {
  const inner = globalThis.fetch;
  let release!: () => void;
  const opened = new Promise<void>((r) => (release = r));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, "http://localhost").pathname;
    if (match((init?.method ?? "GET").toUpperCase(), path)) await opened;
    return inner(input, init);
  });
  return () => act(async () => release());
}

async function load() {
  await act(async () => {
    await Promise.all([refreshWatchlist(), refreshPortfolio()]);
  });
}

function sseRow(ticker: string, price: number, timestamp: string, reference = price) {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: reference,
    direction: "flat",
    timestamp,
  };
}

/** Open the stream and deliver one event. */
function stream(rows: ReturnType<typeof sseRow>[]) {
  connectPrices();
  const source = FakeEventSource.latest();
  act(() => {
    source.emitOpen();
    source.emitMessage({ prices: rows });
  });
  return source;
}

const row = (t: string) => screen.getByTestId(`watchlist-row-${t}`);
const select = (t: string) => screen.getByTestId(`watchlist-select-${t}`);
const rowTickers = () =>
  Array.from(document.querySelectorAll("[data-testid^='watchlist-row-']")).map((el) =>
    el.getAttribute("data-testid")?.replace("watchlist-row-", ""),
  );
const input = () => screen.getByTestId("watchlist-add-input") as HTMLInputElement;
const submit = () => screen.getByTestId("watchlist-add-submit");
const posts = (api: { calls: MockCall[] }) =>
  api.calls.filter((c) => c.method === "POST" && c.path === "/api/watchlist");

describe("WatchlistPanel", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetSelectionForTests();
    _resetHighlightsForTests();
    sparkRenders.clear();
  });

  afterEach(() => {
    _resetPriceStreamForTests();
    _resetHighlightsForTests();
    vi.useRealTimers();
  });

  describe("states", () => {
    it("shows 10 skeleton rows before the watchlist loads, then rows in server order", async () => {
      setup([entry("NVDA"), entry("AAPL")]);
      const open = gate((m, p) => m === "GET" && p === "/api/watchlist");
      render(<WatchlistPanel />);
      let done!: Promise<void>;
      act(() => {
        done = refreshWatchlist();
      });
      expect(screen.getAllByTestId("watchlist-skeleton-row")).toHaveLength(10);
      await open();
      await act(async () => {
        await done;
      });
      expect(screen.queryAllByTestId("watchlist-skeleton-row")).toHaveLength(0);
      expect(rowTickers()).toEqual(["NVDA", "AAPL"]);
      const panel = screen.getByTestId("watchlist");
      const heading = within(panel).getByRole("heading", { name: "Watchlist" });
      expect(heading.parentElement).toHaveTextContent(/^Watchlist2$/);
    });

    it("shows the load error with a Retry that refetches", async () => {
      const { routes } = setup([]);
      routes["GET /api/watchlist"] = { status: 500, body: { detail: "boom" } };
      render(<WatchlistPanel />);
      await load();
      expect(
        screen.getByText(
          "Couldn't load your watchlist. Check that the server is running, then retry.",
        ),
      ).toBeInTheDocument();
      routes["GET /api/watchlist"] = { status: 200, body: { tickers: [entry("MSFT")] } };
      await userEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByTestId("watchlist-row-MSFT")).toBeInTheDocument();
    });

    it("shows the empty state with the add form still present", async () => {
      setup([]);
      render(<WatchlistPanel />);
      await load();
      expect(screen.getByText("Your watchlist is empty")).toBeInTheDocument();
      expect(
        screen.getByText("Add a ticker above to start streaming its price."),
      ).toBeInTheDocument();
      expect(input()).toBeInTheDocument();
    });

    it("shows a dash, Awaiting price and the placeholder for a row with no price", async () => {
      setup([entry("AAPL"), entry("ZZZZ", null)]);
      render(<WatchlistPanel />);
      await load();
      stream([sseRow("AAPL", 192.5, "2026-12-15T15:30:00.500Z", 190)]);
      expect(screen.getByTestId("price-ZZZZ")).toHaveTextContent("—");
      expect(screen.getByTestId("change-ZZZZ")).toHaveTextContent("Awaiting price");
      const spark = screen.getByTestId("sparkline-ZZZZ");
      expect(spark.querySelector("path")).toBeNull();
      // The priced row shows its live price and change against the reference.
      expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$192.50");
      expect(screen.getByTestId("change-AAPL")).toHaveTextContent("▲ +1.32%");
    });

    it("keeps the ticker in a min-width truncating column with its full title", async () => {
      setup([entry("BRK.AB")]);
      render(<WatchlistPanel />);
      await load();
      const ticker = within(row("BRK.AB")).getByText("BRK.AB");
      expect(ticker).toHaveAttribute("title", "BRK.AB");
      expect(ticker).toHaveClass("min-w-16", "truncate", "font-mono");
    });
  });

  describe("adding", () => {
    it("uppercases as typed, submits on Enter and clears on Esc", async () => {
      const { api } = setup([entry("AAPL")], {
        "POST /api/watchlist": { status: 200, body: entry("PYPL") },
      });
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      await user.type(input(), "pypl");
      expect(input()).toHaveValue("PYPL");
      await user.keyboard("{Escape}");
      expect(input()).toHaveValue("");
      await user.type(input(), "pypl{Enter}");
      await waitFor(() => expect(posts(api)).toHaveLength(1));
      expect(posts(api)[0].body).toEqual({ ticker: "PYPL" });
    });

    it("rejects an invalid ticker client-side with an alert and sends nothing", async () => {
      const { api } = setup([entry("AAPL")]);
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      await user.type(input(), "brk.abc");
      await user.click(submit());
      const error = screen.getByTestId("watchlist-add-error");
      expect(error).toHaveTextContent(TICKER_ERROR);
      expect(error).toHaveAttribute("role", "alert");
      expect(posts(api)).toHaveLength(0);
    });

    it("notices a duplicate, sends nothing and highlights the existing row", async () => {
      const { api } = setup([entry("AAPL"), entry("NVDA")]);
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      await user.type(input(), "aapl");
      await user.click(submit());
      expect(screen.getByTestId("watchlist-add-notice")).toHaveTextContent(
        "AAPL is already on your watchlist.",
      );
      expect(screen.queryByTestId("watchlist-add-error")).toBeNull();
      expect(posts(api)).toHaveLength(0);
      expect(row("AAPL")).toHaveClass("highlight-accent");
      expect(row("AAPL")).toHaveAttribute("data-highlight", "user");
      expect(row("NVDA")).not.toHaveClass("highlight-accent");
      expect(row("NVDA")).not.toHaveAttribute("data-highlight");
      // The highlight ends with its animation.
      fireEvent.animationEnd(row("AAPL"));
      expect(row("AAPL")).not.toHaveClass("highlight-accent");
      expect(row("AAPL")).not.toHaveAttribute("data-highlight");
    });

    it("posts once on a double click, shows Adding… and appends the new row last", async () => {
      const { api, routes } = setup([entry("AAPL"), entry("NVDA")], {
        "POST /api/watchlist": { status: 200, body: entry("PYPL") },
      });
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      const open = gate((m, p) => m === "POST" && p === "/api/watchlist");
      routes["GET /api/watchlist"] = {
        status: 200,
        body: { tickers: [entry("AAPL"), entry("NVDA"), entry("PYPL")] },
      };
      await user.type(input(), "pypl");
      await user.click(submit());
      await user.click(submit());
      expect(submit()).toHaveTextContent("Adding…");
      expect(submit()).toBeDisabled();
      expect(input()).toHaveAttribute("readonly");
      await open();
      await waitFor(() => expect(rowTickers()).toEqual(["AAPL", "NVDA", "PYPL"]));
      expect(posts(api)).toHaveLength(1);
      expect(input()).toHaveValue("");
      expect(submit()).toHaveTextContent("Add ticker");
      expect(row("PYPL")).toHaveClass("highlight-accent");
      expect(row("PYPL")).toHaveAttribute("data-highlight", "user");
    });

    it("shows a server error verbatim and clears it when the input changes", async () => {
      setup([entry("AAPL")], {
        "POST /api/watchlist": { status: 422, body: { detail: "ticker: Invalid ticker 'ZZZZZ'" } },
      });
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      await user.type(input(), "zzzzz");
      await user.click(submit());
      const error = await screen.findByTestId("watchlist-add-error");
      expect(error).toHaveTextContent("ticker: Invalid ticker 'ZZZZZ'");
      await user.type(input(), "{Backspace}");
      expect(screen.queryByTestId("watchlist-add-error")).toBeNull();
    });
  });

  describe("AI highlight", () => {
    it("glows the row with source ai for 1500 ms through the shared store", async () => {
      setup([entry("AAPL"), entry("NVDA")]);
      render(<WatchlistPanel />);
      await load();
      vi.useFakeTimers();
      act(() => highlightTickers(["AAPL"], "ai"));
      expect(row("AAPL")).toHaveClass("highlight-accent");
      expect(row("AAPL")).toHaveAttribute("data-highlight", "ai");
      expect(row("NVDA")).not.toHaveClass("highlight-accent");
      act(() => {
        vi.advanceTimersByTime(1499);
      });
      expect(row("AAPL")).toHaveAttribute("data-highlight", "ai");
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(row("AAPL")).not.toHaveClass("highlight-accent");
      expect(row("AAPL")).not.toHaveAttribute("data-highlight");
    });

    it("lets a later manual glow take over an AI glow on the same row", async () => {
      setup([entry("AAPL")]);
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      act(() => highlightTickers(["AAPL"], "ai"));
      await user.type(input(), "aapl");
      await user.click(submit());
      expect(row("AAPL")).toHaveClass("highlight-accent");
      expect(row("AAPL")).toHaveAttribute("data-highlight", "user");
    });
  });

  describe("removing", () => {
    it("deletes the ticker and drops the row after the refetch", async () => {
      const { api, routes } = setup([entry("AAPL"), entry("PYPL")], {
        "DELETE /api/watchlist/PYPL": { status: 204 },
      });
      render(<WatchlistPanel />);
      await load();
      routes["GET /api/watchlist"] = { status: 200, body: { tickers: [entry("AAPL")] } };
      await userEvent.click(screen.getByTestId("watchlist-remove-PYPL"));
      await waitFor(() => expect(screen.queryByTestId("watchlist-row-PYPL")).toBeNull());
      expect(api.calls.some((c) => c.method === "DELETE" && c.path === "/api/watchlist/PYPL")).toBe(
        true,
      );
    });

    it("disables the remove control while its removal is in flight", async () => {
      const { api, routes } = setup([entry("AAPL"), entry("PYPL")], {
        "DELETE /api/watchlist/PYPL": { status: 204 },
      });
      render(<WatchlistPanel />);
      await load();
      const open = gate((m) => m === "DELETE");
      routes["GET /api/watchlist"] = { status: 200, body: { tickers: [entry("AAPL")] } };
      await userEvent.click(screen.getByTestId("watchlist-remove-PYPL"));
      expect(screen.getByTestId("watchlist-remove-PYPL")).toBeDisabled();
      await userEvent.click(screen.getByTestId("watchlist-remove-PYPL"));
      await open();
      await waitFor(() => expect(screen.queryByTestId("watchlist-row-PYPL")).toBeNull());
      expect(api.calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
    });

    it("counts a 404 from a concurrent removal as removed", async () => {
      const { routes } = setup([entry("AAPL"), entry("PYPL")], {
        "DELETE /api/watchlist/PYPL": { status: 404, body: { detail: "PYPL is not on the watchlist" } },
      });
      render(<WatchlistPanel />);
      await load();
      routes["GET /api/watchlist"] = { status: 200, body: { tickers: [entry("AAPL")] } };
      await userEvent.click(screen.getByTestId("watchlist-remove-PYPL"));
      await waitFor(() => expect(screen.queryByTestId("watchlist-row-PYPL")).toBeNull());
      expect(screen.queryByText(/Couldn't remove/)).toBeNull();
    });

    it("shows the remove failure in the message line", async () => {
      setup([entry("AAPL"), entry("PYPL")], {
        "DELETE /api/watchlist/PYPL": { status: 500, body: { detail: "Internal Server Error" } },
      });
      render(<WatchlistPanel />);
      await load();
      await userEvent.click(screen.getByTestId("watchlist-remove-PYPL"));
      expect(await screen.findByText("Couldn't remove PYPL. Try again.")).toBeInTheDocument();
      expect(row("PYPL")).toBeInTheDocument();
      expect(screen.getByTestId("watchlist-remove-PYPL")).toBeEnabled();
    });

    it("labels the remove control and explains that a held ticker keeps streaming", async () => {
      setup([entry("AAPL"), entry("NVDA")], {
        "GET /api/portfolio": { status: 200, body: portfolioHolding("AAPL") },
      });
      render(<WatchlistPanel />);
      await load();
      const held = screen.getByTestId("watchlist-remove-AAPL");
      expect(held).toHaveAttribute("aria-label", "Remove AAPL from watchlist");
      expect(held).toHaveAttribute("title", "You hold AAPL, so its price keeps streaming.");
      expect(screen.getByTestId("watchlist-remove-NVDA")).not.toHaveAttribute("title");
    });

    it("never selects the row when its remove control is clicked", async () => {
      setup([entry("AAPL"), entry("NVDA")], {
        "DELETE /api/watchlist/NVDA": { status: 500, body: { detail: "x" } },
      });
      render(<WatchlistPanel />);
      await load();
      await userEvent.click(screen.getByTestId("watchlist-remove-NVDA"));
      expect(selectionStore.getState().selected).toBeNull();
    });
  });

  describe("selection", () => {
    it("selects with a real button by click, Enter or Space", async () => {
      setup([entry("AAPL"), entry("NVDA"), entry("MSFT")]);
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      // The row is a plain container: no button role and no tab stop of its own (review WR-05).
      expect(row("AAPL")).not.toHaveAttribute("role");
      expect(row("AAPL")).not.toHaveAttribute("tabindex");
      expect(select("AAPL").tagName).toBe("BUTTON");
      expect(select("AAPL")).toHaveAttribute("type", "button");
      expect(select("AAPL")).toHaveAttribute("aria-pressed", "false");

      // Pointer users still click anywhere on the row.
      await user.click(row("NVDA"));
      expect(select("NVDA")).toHaveAttribute("aria-pressed", "true");
      expect(row("NVDA")).toHaveAttribute("data-selected", "true");
      expect(row("AAPL")).toHaveAttribute("data-selected", "false");
      expect(selectionStore.getState().selected).toBe("NVDA");

      select("MSFT").focus();
      await user.keyboard("{Enter}");
      expect(selectionStore.getState().selected).toBe("MSFT");
      expect(select("MSFT")).toHaveAttribute("aria-pressed", "true");

      select("AAPL").focus();
      await user.keyboard(" ");
      expect(selectionStore.getState().selected).toBe("AAPL");
      expect(row("AAPL")).toHaveAttribute("data-selected", "true");
      expect(select("MSFT")).toHaveAttribute("aria-pressed", "false");
    });

    it("keeps exactly one selection per click", async () => {
      setup([entry("AAPL"), entry("NVDA")]);
      const user = userEvent.setup();
      render(<WatchlistPanel />);
      await load();
      const seq = () => selectionStore.getState().selectSeq;

      const before = seq();
      await user.click(select("NVDA"));
      expect(seq()).toBe(before + 1);
      expect(selectionStore.getState().selected).toBe("NVDA");

      await user.click(row("NVDA"));
      expect(seq()).toBe(before + 2);
    });

    it("nests no interactive control inside another", async () => {
      setup([entry("AAPL"), entry("NVDA"), entry("MSFT")]);
      render(<WatchlistPanel />);
      await load();
      for (const t of ["AAPL", "NVDA", "MSFT"]) {
        const r = row(t);
        // No control has an interactive ancestor, the row itself included.
        for (const control of r.querySelectorAll("button")) {
          expect(control.parentElement?.closest("button, [role='button'], [tabindex]")).toBeNull();
        }
        expect(r.querySelectorAll("button button")).toHaveLength(0);
        const remove = screen.getByTestId(`watchlist-remove-${t}`);
        expect(select(t).contains(remove)).toBe(false);
      }
    });

    it("moves the selection to the row that took the removed row's place", async () => {
      const { routes } = setup([entry("AAPL"), entry("NVDA"), entry("MSFT")], {
        "DELETE /api/watchlist/NVDA": { status: 204 },
      });
      render(<WatchlistPanel />);
      await load();
      await userEvent.click(row("NVDA"));
      routes["GET /api/watchlist"] = {
        status: 200,
        body: { tickers: [entry("AAPL"), entry("MSFT")] },
      };
      await userEvent.click(screen.getByTestId("watchlist-remove-NVDA"));
      await waitFor(() => expect(screen.queryByTestId("watchlist-row-NVDA")).toBeNull());
      expect(selectionStore.getState().selected).toBe("MSFT");
      expect(row("MSFT")).toHaveAttribute("data-selected", "true");
    });
  });

  describe("render isolation", () => {
    it("re-renders only the row whose ticker changed", async () => {
      setup([entry("AAPL"), entry("NVDA")]);
      render(<WatchlistPanel />);
      await load();
      const source = stream([
        sseRow("AAPL", 192.5, "2026-12-15T15:30:00.000Z"),
        sseRow("NVDA", 500, "2026-12-15T15:30:00.000Z"),
      ]);
      const aaplBefore = sparkRenders.get("AAPL") ?? 0;
      const nvdaBefore = sparkRenders.get("NVDA") ?? 0;
      expect(aaplBefore).toBeGreaterThan(0);
      expect(nvdaBefore).toBeGreaterThan(0);

      act(() => {
        source.emitMessage({
          prices: [
            sseRow("AAPL", 192.6, "2026-12-15T15:30:00.500Z"),
            sseRow("NVDA", 500, "2026-12-15T15:30:00.000Z"), // unchanged
          ],
        });
      });

      expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$192.60");
      expect(sparkRenders.get("AAPL")).toBe(aaplBefore + 1);
      expect(sparkRenders.get("NVDA")).toBe(nvdaBefore);
    });
  });
});
