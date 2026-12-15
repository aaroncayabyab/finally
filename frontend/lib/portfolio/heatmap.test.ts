// frontend/lib/portfolio/heatmap.test.ts
// The heat color scale and the frozen treemap layout (PFUI-01, RESEARCH Pattern 5).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { accountStore } from "@/lib/account/accountStore";
import type { Portfolio, Position, PriceRow } from "@/lib/api/types";
import { TREEMAP_RELAYOUT_MS } from "@/lib/chartTiming";
import { marketStore } from "@/lib/market/marketStore";

import type { LivePosition } from "./derive";
import { computeSizes, heatColor, heatLayoutStore, HEAT_CLAMP_PCT, startHeatLayout } from "./heatmap";

function position(ticker: string, quantity: number, avg: number): Position {
  return {
    ticker,
    quantity,
    avg_cost: avg,
    current_price: null,
    market_value: null,
    unrealized_pnl: null,
    unrealized_pnl_percent: null,
  };
}

function portfolio(...positions: Position[]): Portfolio {
  return { cash_balance: 1000, total_value: null, unrealized_pnl: null, positions };
}

function live(ticker: string, marketValue: number | null): LivePosition {
  return {
    ...position(ticker, 1, 100),
    price: marketValue,
    marketValue,
    pnl: null,
    pnlPct: null,
    weight: null,
  };
}

function row(ticker: string, price: number): PriceRow {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp: "2026-12-15T12:00:00Z",
  };
}

function setPrices(prices: Record<string, number>): void {
  const rows: Record<string, PriceRow> = {};
  for (const [t, p] of Object.entries(prices)) rows[t] = row(t, p);
  marketStore.setState({ prices: rows });
}

function setPortfolioData(p: Portfolio): void {
  accountStore.setState({ portfolio: { data: p, status: "ready", error: null } });
}

describe("heatColor", () => {
  it("is the neutral token at exactly 0% and when there is no P&L", () => {
    expect(heatColor(0)).toBe("var(--color-heat-0)");
    expect(heatColor(null)).toBe("var(--color-heat-0)");
  });

  it("reaches the profit pole at +5% and clamps beyond it", () => {
    expect(HEAT_CLAMP_PCT).toBe(5);
    expect(heatColor(5)).toBe(
      "color-mix(in oklab, var(--color-heat-0), var(--color-heat-up) 100%)",
    );
    expect(heatColor(7)).toBe(heatColor(5));
  });

  it("reaches the loss pole at -5% and clamps beyond it", () => {
    expect(heatColor(-5)).toBe(
      "color-mix(in oklab, var(--color-heat-0), var(--color-heat-down) 100%)",
    );
    expect(heatColor(-9)).toBe(heatColor(-5));
  });

  it("mixes linearly between the neutral token and the pole", () => {
    expect(heatColor(2.5)).toBe(
      "color-mix(in oklab, var(--color-heat-0), var(--color-heat-up) 50%)",
    );
    expect(heatColor(-1.33)).toBe(
      "color-mix(in oklab, var(--color-heat-0), var(--color-heat-down) 26.6%)",
    );
  });
});

describe("computeSizes", () => {
  it("keeps server order and sizes each tile by its market value", () => {
    expect(computeSizes([live("TSLA", 500), live("AAPL", 1900), live("MSFT", 410)])).toEqual({
      tickers: ["TSLA", "AAPL", "MSFT"],
      sizes: { TSLA: 500, AAPL: 1900, MSFT: 410 },
    });
  });

  it("leaves out positions with no price or no value", () => {
    expect(computeSizes([live("ZZZZ", null), live("AAPL", 1900), live("NUL", 0)])).toEqual({
      tickers: ["AAPL"],
      sizes: { AAPL: 1900 },
    });
  });
});

describe("startHeatLayout", () => {
  let stop: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    accountStore.setState(accountStore.getInitialState(), true);
    marketStore.setState(marketStore.getInitialState(), true);
    heatLayoutStore.setState(heatLayoutStore.getInitialState(), true);
  });

  afterEach(() => {
    stop?.();
    stop = null;
    vi.useRealTimers();
  });

  it("lays out at once from the current portfolio and prices", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190), position("TSLA", 2, 250)));
    setPrices({ AAPL: 200, TSLA: 240 });
    stop = startHeatLayout();
    const { tickers, sizes } = heatLayoutStore.getState();
    expect(tickers).toEqual(["AAPL", "TSLA"]);
    expect(sizes).toEqual({ AAPL: 2000, TSLA: 480 });
  });

  it("ignores price ticks between relayouts", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    setPrices({ AAPL: 200 });
    stop = startHeatLayout();
    const before = heatLayoutStore.getState();
    setPrices({ AAPL: 210 });
    vi.advanceTimersByTime(TREEMAP_RELAYOUT_MS - 1);
    expect(heatLayoutStore.getState()).toBe(before);
  });

  it("recomputes at once when the portfolio is refetched", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    setPrices({ AAPL: 200, TSLA: 240 });
    stop = startHeatLayout();
    const version = heatLayoutStore.getState().version;
    setPortfolioData(portfolio(position("AAPL", 10, 190), position("TSLA", 1, 250)));
    expect(heatLayoutStore.getState().tickers).toEqual(["AAPL", "TSLA"]);
    expect(heatLayoutStore.getState().sizes.TSLA).toBe(240);
    expect(heatLayoutStore.getState().version).toBe(version + 1);
  });

  it("recomputes from current prices every TREEMAP_RELAYOUT_MS", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    setPrices({ AAPL: 200 });
    stop = startHeatLayout();
    setPrices({ AAPL: 210 });
    vi.advanceTimersByTime(TREEMAP_RELAYOUT_MS);
    expect(heatLayoutStore.getState().sizes).toEqual({ AAPL: 2100 });
  });

  it("writes nothing when a relayout gives the same sizes", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    setPrices({ AAPL: 200 });
    stop = startHeatLayout();
    const before = heatLayoutStore.getState();
    vi.advanceTimersByTime(TREEMAP_RELAYOUT_MS * 2);
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    expect(heatLayoutStore.getState()).toBe(before);
  });

  it("relays out at once when a held ticker gains its first price", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190), position("ZZZZ", 1, 50)));
    setPrices({ AAPL: 200 });
    stop = startHeatLayout();
    expect(heatLayoutStore.getState().tickers).toEqual(["AAPL"]);
    setPrices({ AAPL: 201, ZZZZ: 55 });
    expect(heatLayoutStore.getState().tickers).toEqual(["AAPL", "ZZZZ"]);
    expect(heatLayoutStore.getState().sizes).toEqual({ AAPL: 2010, ZZZZ: 55 });
  });

  it("stops listening and clears its interval on cleanup", () => {
    setPortfolioData(portfolio(position("AAPL", 10, 190)));
    setPrices({ AAPL: 200 });
    const cleanup = startHeatLayout();
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    const before = heatLayoutStore.getState();
    setPortfolioData(portfolio(position("AAPL", 20, 190)));
    setPrices({ AAPL: 210, TSLA: 1 });
    vi.advanceTimersByTime(TREEMAP_RELAYOUT_MS);
    expect(heatLayoutStore.getState()).toBe(before);
  });
});
