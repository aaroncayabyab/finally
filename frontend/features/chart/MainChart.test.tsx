// frontend/features/chart/MainChart.test.tsx
// The main chart (MKT-04, 02-UI-SPEC "Main chart panel"): it follows the selection, shows the
// live price and change in its header, and reports its plot state through data-state and
// data-reason (charts render at 0x0 in jsdom, so geometry is not asserted; RESEARCH Pitfall 9).
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MainChart } from "@/features/chart/MainChart";
import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import type { PriceRow, WatchlistEntry } from "@/lib/api/types";
import { MAIN_CHART_THROTTLE_MS } from "@/lib/chartTiming";
import { marketStore } from "@/lib/market/marketStore";
import type { Point } from "@/lib/market/series";
import { _resetSelectionForTests, selectTicker } from "@/lib/ui/selectionStore";

const T0 = Date.parse("2026-12-15T15:30:00.000Z");

function row(ticker: string, price: number, reference = price): PriceRow {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: reference,
    direction: "flat",
    timestamp: new Date(T0).toISOString(),
  };
}

const points = (...values: number[]): Point[] => values.map((v, i) => ({ t: T0 + i * 500, v }));

const entry = (ticker: string, price: number | null = null): WatchlistEntry => ({
  ticker,
  price,
  previous_price: price,
  reference_price: price,
});

function watchlist(entries: WatchlistEntry[]) {
  accountStore.setState({ watchlist: { data: entries, status: "ready", error: null } });
}

/** The stream is open and has delivered these rows and series. */
function stream(prices: Record<string, PriceRow>, series: Record<string, Point[]>) {
  marketStore.setState({
    prices,
    series,
    received: true,
    firstTickAt: T0,
    lastTickAt: T0,
    status: "connected",
    epoch: 1,
  });
}

const chart = () => screen.getByTestId("main-chart");

describe("MainChart", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetSelectionForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows Nothing selected when the loaded watchlist offers no ticker", () => {
    watchlist([]);
    render(<MainChart />);

    expect(chart()).toHaveAttribute("data-state", "warming");
    expect(chart()).toHaveAttribute("data-reason", "nothing-selected");
    expect(chart()).toHaveAttribute("data-ticker", "");
    expect(screen.getByText("Nothing selected")).toBeInTheDocument();
    expect(screen.getByText("Add a ticker to the watchlist to see its chart.")).toBeInTheDocument();
  });

  it("shows a plot skeleton, not Nothing selected, while the watchlist is still loading", () => {
    render(<MainChart />);

    expect(chart()).toHaveAttribute("data-state", "warming");
    expect(chart()).toHaveAttribute("data-reason", "loading");
    expect(screen.queryByText("Nothing selected")).toBeNull();
    expect(chart().querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0);
  });

  it("shows dashes and Awaiting first price for a selected ticker with no price anywhere", () => {
    watchlist([entry("ZZZZ")]);
    stream({}, {});
    act(() => selectTicker("ZZZZ"));
    render(<MainChart />);

    expect(chart()).toHaveAttribute("data-state", "warming");
    expect(chart()).toHaveAttribute("data-reason", "awaiting-price");
    expect(chart()).toHaveAttribute("data-ticker", "ZZZZ");
    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("—");
    expect(screen.getByTestId("main-chart-change")).toHaveTextContent("—");
    expect(screen.getByText("Awaiting first price for ZZZZ")).toBeInTheDocument();
    expect(screen.getByText("The chart starts when the first price arrives.")).toBeInTheDocument();
  });

  it("leaves the awaiting state for ready once the first prices arrive", () => {
    vi.useFakeTimers();
    watchlist([entry("ZZZZ")]);
    stream({}, {});
    act(() => selectTicker("ZZZZ"));
    render(<MainChart />);
    expect(chart()).toHaveAttribute("data-reason", "awaiting-price");

    act(() => {
      marketStore.setState({
        prices: { ZZZZ: row("ZZZZ", 42) },
        series: { ZZZZ: points(41.5, 42) },
      });
    });
    act(() => {
      vi.advanceTimersByTime(MAIN_CHART_THROTTLE_MS);
    });

    expect(chart()).toHaveAttribute("data-state", "ready");
    expect(screen.queryByText("Awaiting first price for ZZZZ")).toBeNull();
    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("$42.00");
  });

  it("shows a skeleton for 300 ms, then Collecting live prices with a single point", () => {
    vi.useFakeTimers();
    watchlist([entry("AAPL", 190)]);
    stream({ AAPL: row("AAPL", 190) }, { AAPL: points(190) });
    act(() => selectTicker("AAPL"));
    render(<MainChart />);

    expect(chart()).toHaveAttribute("data-state", "warming");
    expect(chart()).toHaveAttribute("data-reason", "collecting");
    expect(screen.queryByText("Collecting live prices…")).toBeNull();
    expect(chart().querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(chart()).toHaveAttribute("data-state", "warming");
    expect(screen.getByText("Collecting live prices…")).toBeInTheDocument();
    expect(screen.getByText("The chart fills in as prices stream in.")).toBeInTheDocument();
  });

  it("is ready with 2 points and labels the plot with the ticker and last price", () => {
    watchlist([entry("AAPL", 190)]);
    stream({ AAPL: row("AAPL", 192.5, 190) }, { AAPL: points(191, 192.5) });
    act(() => selectTicker("AAPL"));
    render(<MainChart />);

    expect(chart()).toHaveAttribute("data-state", "ready");
    expect(chart()).toHaveAttribute("data-reason", "ready");
    expect(chart()).toHaveAttribute("data-ticker", "AAPL");
    expect(
      screen.getByRole("img", { name: "AAPL price since page load, last $192.50" }),
    ).toBeInTheDocument();
  });

  it("shows the ticker, live price, signed change against the reference and the caption", () => {
    watchlist([entry("AAPL", 190)]);
    stream({ AAPL: row("AAPL", 192.5, 190) }, { AAPL: points(191, 192.5) });
    act(() => selectTicker("AAPL"));
    render(<MainChart />);

    expect(screen.getByTestId("main-chart-ticker")).toHaveTextContent("AAPL");
    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("$192.50");
    const change = screen.getByTestId("main-chart-change");
    expect(change).toHaveTextContent("+$2.50");
    expect(change).toHaveTextContent("+1.32%");
    expect(change.textContent?.startsWith("▲")).toBe(true);
    expect(change).toHaveAttribute("data-sign", "up");
    expect(screen.getByText("Live · since page load")).toBeInTheDocument();
  });

  it("falls back to the watchlist entry for the price before the stream prices the ticker", () => {
    watchlist([entry("PYPL", 61.25)]);
    stream({}, {});
    act(() => selectTicker("PYPL"));
    render(<MainChart />);

    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("$61.25");
    expect(chart()).toHaveAttribute("data-reason", "collecting");
  });

  it("switches to another ticker when the selection changes", () => {
    watchlist([entry("AAPL", 190), entry("MSFT", 420)]);
    stream(
      { AAPL: row("AAPL", 192.5, 190), MSFT: row("MSFT", 421, 420) },
      { AAPL: points(191, 192.5), MSFT: points(420.5, 421) },
    );
    act(() => selectTicker("AAPL"));
    render(<MainChart />);
    expect(chart()).toHaveAttribute("data-ticker", "AAPL");

    act(() => selectTicker("MSFT"));

    expect(chart()).toHaveAttribute("data-ticker", "MSFT");
    expect(chart()).toHaveAttribute("data-state", "ready");
    expect(screen.getByTestId("main-chart-ticker")).toHaveTextContent("MSFT");
    expect(
      screen.getByRole("img", { name: "MSFT price since page load, last $421.00" }),
    ).toBeInTheDocument();
  });

  it("does not flash the price when switching tickers", () => {
    watchlist([entry("AAPL", 190), entry("NVDA", 500)]);
    stream(
      { AAPL: row("AAPL", 190), NVDA: row("NVDA", 500) },
      { AAPL: points(189.5, 190), NVDA: points(499.5, 500) },
    );
    act(() => selectTicker("AAPL"));
    render(<MainChart />);
    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("$190.00");

    // A selection switch is not a tick (review WR-02, MKT-02).
    act(() => selectTicker("NVDA"));
    const price = screen.getByTestId("main-chart-price");
    expect(price).toHaveTextContent("$500.00");
    expect(price).not.toHaveClass("flash-up");
    expect(price).not.toHaveClass("flash-down");

    // The next real NVDA tick, in the same epoch and connected, flashes as usual.
    act(() => {
      marketStore.setState((s) => ({
        prices: { ...s.prices, NVDA: row("NVDA", 501, 500) },
        series: { ...s.series, NVDA: points(499.5, 500, 501) },
      }));
    });
    expect(screen.getByTestId("main-chart-price")).toHaveTextContent("$501.00");
    expect(screen.getByTestId("main-chart-price")).toHaveClass("flash-up");
  });

  it("redraws the plot at most once per MAIN_CHART_THROTTLE_MS", () => {
    vi.useFakeTimers();
    watchlist([entry("AAPL", 190)]);
    stream({ AAPL: row("AAPL", 192.5, 190) }, { AAPL: points(191, 192.5) });
    act(() => selectTicker("AAPL"));
    render(<MainChart />);

    act(() => {
      marketStore.setState({ series: { AAPL: points(191, 192.5, 193) } });
    });
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "AAPL price since page load, last $192.50",
    );

    act(() => {
      vi.advanceTimersByTime(MAIN_CHART_THROTTLE_MS);
    });
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "AAPL price since page load, last $193.00",
    );
  });
});
