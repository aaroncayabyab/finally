// frontend/hooks/useLivePortfolio.test.tsx
// The live portfolio follows held tickers' SSE prices and ignores everything else.
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { accountStore } from "@/lib/account/accountStore";
import type { Portfolio, PriceRow } from "@/lib/api/types";
import { marketStore } from "@/lib/market/marketStore";

import { useLivePortfolio } from "./useLivePortfolio";

const PORTFOLIO: Portfolio = {
  cash_balance: 8100,
  total_value: 10000,
  unrealized_pnl: 0,
  positions: [
    {
      ticker: "AAPL",
      quantity: 10,
      avg_cost: 190,
      current_price: 190,
      market_value: 1900,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    },
  ],
};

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
  act(() => marketStore.setState({ prices: rows }));
}

function setPortfolioData(p: Portfolio): void {
  act(() => accountStore.setState({ portfolio: { data: p, status: "ready", error: null } }));
}

describe("useLivePortfolio", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    accountStore.setState(accountStore.getInitialState(), true);
  });

  it("returns null before the portfolio resource has data", () => {
    const { result } = renderHook(() => useLivePortfolio());
    expect(result.current).toBeNull();
  });

  it("values held positions at the API price until a live price arrives", () => {
    const { result } = renderHook(() => useLivePortfolio());
    setPortfolioData(PORTFOLIO);
    expect(result.current?.totalValue).toBe(10000);
    expect(result.current?.positions[0].price).toBe(190);
  });

  it("follows marketStore price updates for held tickers", () => {
    const { result } = renderHook(() => useLivePortfolio());
    setPortfolioData(PORTFOLIO);
    setPrices({ AAPL: 192.5 });
    expect(result.current?.totalValue).toBe(10025);
    expect(result.current?.unrealizedPnl).toBe(25);
    setPrices({ AAPL: 189 });
    expect(result.current?.totalValue).toBe(9990);
    expect(result.current?.unrealizedPnl).toBe(-10);
  });

  it("does not re-render when only an unheld ticker's price changes", () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useLivePortfolio();
    });
    setPortfolioData(PORTFOLIO);
    setPrices({ AAPL: 192.5, MSFT: 400 });
    const before = renders;
    const value = result.current;
    expect(value?.totalValue).toBe(10025);
    setPrices({ AAPL: 192.5, MSFT: 401 });
    setPrices({ AAPL: 192.5, MSFT: 402, NVDA: 900 });
    expect(renders).toBe(before);
    expect(result.current).toBe(value);
  });

  it("re-derives when a refetch replaces the portfolio", () => {
    const { result } = renderHook(() => useLivePortfolio());
    setPortfolioData(PORTFOLIO);
    setPrices({ AAPL: 200, MSFT: 300 });
    setPortfolioData({
      ...PORTFOLIO,
      cash_balance: 7500,
      positions: [
        ...PORTFOLIO.positions,
        {
          ticker: "MSFT",
          quantity: 2,
          avg_cost: 300,
          current_price: 300,
          market_value: 600,
          unrealized_pnl: 0,
          unrealized_pnl_percent: 0,
        },
      ],
    });
    expect(result.current?.positions.map((p) => p.ticker)).toEqual(["AAPL", "MSFT"]);
    expect(result.current?.totalValue).toBe(7500 + 2000 + 600);
  });
});
