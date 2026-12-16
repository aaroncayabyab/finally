// frontend/lib/portfolio/derive.test.ts
// Browser valuation against the backend contract (backend/tests/services/test_valuation.py).
import { describe, expect, it } from "vitest";

import type { Portfolio, Position } from "@/lib/api/types";

import { derivePortfolio, round2 } from "./derive";

/** A position as GET /api/portfolio sends it; price-derived fields follow `current_price`. */
function pos(ticker: string, quantity: number, avg_cost: number, current_price: number | null = null): Position {
  return {
    ticker,
    quantity,
    avg_cost,
    current_price,
    market_value: null,
    unrealized_pnl: null,
    unrealized_pnl_percent: null,
  };
}

function portfolio(cash: number, positions: Position[]): Portfolio {
  return { cash_balance: cash, total_value: null, unrealized_pnl: null, positions };
}

describe("round2", () => {
  it("rounds half away from zero on the shortest decimal representation", () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(0.125)).toBe(0.13);
  });

  it("leaves two-place values alone and never returns negative zero", () => {
    expect(round2(192.5)).toBe(192.5);
    expect(round2(10025)).toBe(10025);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
    expect(Object.is(round2(-0), 0)).toBe(true);
  });

  it("falls back to plain rounding for values printed in exponent form", () => {
    expect(round2(1e-7)).toBe(0);
    expect(round2(1e21)).toBe(1e21);
  });
});

describe("derivePortfolio", () => {
  it("reproduces the PLAN.md example exactly", () => {
    const out = derivePortfolio(portfolio(8100, [pos("AAPL", 10, 190)]), { AAPL: 192.5 });
    expect(out.cash).toBe(8100);
    expect(out.totalValue).toBe(10025);
    expect(out.unrealizedPnl).toBe(25);
    expect(out.positions[0]).toMatchObject({
      ticker: "AAPL",
      price: 192.5,
      marketValue: 1925,
      pnl: 25,
      pnlPct: 1.32,
      weight: 1,
    });
  });

  it("shows exactly zero P&L for a position priced at its average cost", () => {
    const out = derivePortfolio(portfolio(0, [pos("AAPL", 3.3333, 190.1234)]), { AAPL: 190.1234 });
    expect(Object.is(out.positions[0].pnl, 0)).toBe(true);
    expect(Object.is(out.positions[0].pnlPct, 0)).toBe(true);
    expect(Object.is(out.unrealizedPnl, 0)).toBe(true);
  });

  it("prices from the API current_price when the live map lacks the ticker", () => {
    const out = derivePortfolio(portfolio(0, [pos("AAPL", 10, 190, 191)]), {});
    expect(out.positions[0].price).toBe(191);
    expect(out.positions[0].marketValue).toBe(1910);
  });

  it("prefers the live SSE price over the API current_price", () => {
    const out = derivePortfolio(portfolio(0, [pos("AAPL", 10, 190, 191)]), { AAPL: 192.5 });
    expect(out.positions[0].price).toBe(192.5);
    expect(out.totalValue).toBe(1925);
  });

  it("ignores live entries that are null, undefined or not finite", () => {
    const out = derivePortfolio(
      portfolio(0, [pos("A", 1, 1, 2), pos("B", 1, 1, 3), pos("C", 1, 1, 4)]),
      { A: null, B: undefined, C: Number.NaN },
    );
    expect(out.positions.map((p) => p.price)).toEqual([2, 3, 4]);
  });

  it("propagates an unpriced position as null and never counts it as $0 or at cost", () => {
    const out = derivePortfolio(
      portfolio(5000, [pos("AAPL", 10, 190), pos("PYPL", 2, 60)]),
      { AAPL: 192.5 },
    );
    const [aapl, pypl] = out.positions;
    expect(pypl).toMatchObject({
      ticker: "PYPL",
      quantity: 2,
      avg_cost: 60,
      price: null,
      marketValue: null,
      pnl: null,
      pnlPct: null,
      weight: null,
    });
    expect(out.totalValue).toBeNull();
    expect(out.unrealizedPnl).toBeNull();
    expect(out.unrealizedPnlPct).toBeNull();
    expect(out.cash).toBe(5000);
    expect(aapl).toMatchObject({ marketValue: 1925, pnl: 25, pnlPct: 1.32, weight: 1 });
  });

  it("with no positions the total equals cash and P&L is zero", () => {
    const out = derivePortfolio(portfolio(10000, []), {});
    expect(out).toEqual({
      cash: 10000,
      totalValue: 10000,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
      costBasis: 0,
      positions: [],
    });
  });

  it("computes the header P&L percent over the total cost basis (A2)", () => {
    // Cost 1900 + 400 = 2300; P&L 25 + (-20) = 5; 5 / 2300 * 100 = 0.2173... -> 0.22
    const out = derivePortfolio(
      portfolio(0, [pos("AAPL", 10, 190), pos("MSFT", 2, 200)]),
      { AAPL: 192.5, MSFT: 190 },
    );
    expect(out.costBasis).toBe(2300);
    expect(out.unrealizedPnl).toBe(5);
    expect(out.unrealizedPnlPct).toBe(0.22);
  });

  it("weights each priced position by its share of the priced market value", () => {
    const out = derivePortfolio(
      portfolio(0, [pos("A", 3, 10), pos("B", 1, 10), pos("C", 1, 10)]),
      { A: 10, B: 10 },
    );
    expect(out.positions.map((p) => p.weight)).toEqual([0.75, 0.25, null]);
  });

  it("rounds market value half up to cents like the backend", () => {
    const out = derivePortfolio(portfolio(0, [pos("ZZZZ", 0.5, 0.01)]), { ZZZZ: 0.01 });
    expect(out.positions[0].marketValue).toBe(0.01); // 0.005 -> 0.01, not banker's 0.00
    expect(out.positions[0].pnl).toBe(0);
    expect(out.totalValue).toBe(0.01);
  });

  it("reports losses as negative values", () => {
    const out = derivePortfolio(portfolio(0, [pos("AAPL", 10, 200)]), { AAPL: 190 });
    expect(out.positions[0].pnl).toBe(-100);
    expect(out.positions[0].pnlPct).toBe(-5);
    expect(out.unrealizedPnl).toBe(-100);
  });

  it("matches the server's cents for a multi-lot average (review WR-04)", () => {
    // 100 @ $10.00 + 200 @ $10.01: the server reports avg_cost 10.0067 and values the position
    // from it (backend test_multi_lot_pnl_matches_the_reported_average_cost).
    const out = derivePortfolio(portfolio(6998, [pos("AAPL", 300, 10.0067)]), { AAPL: 10 });
    expect(out.positions[0].marketValue).toBe(3000);
    expect(out.positions[0].pnl).toBe(-2.01);
    expect(out.positions[0].pnlPct).toBe(-0.07);
    expect(out.totalValue).toBe(9998);
  });

  it("stays exact where the product passes 2^53", () => {
    const out = derivePortfolio(portfolio(0, [pos("BIG", 1_000_000_000, 1)]), { BIG: 99999.99 });
    expect(out.positions[0].marketValue).toBe(99999990000000);
    expect(out.totalValue).toBe(99999990000000);
  });

  it("totals carry no float drift across many fractional positions", () => {
    // 0.1 + 0.2 in floats is 0.30000000000000004; cent arithmetic is exact.
    const out = derivePortfolio(portfolio(0.1, [pos("A", 1, 0.2), pos("B", 1, 0.1)]), {
      A: 0.2,
      B: 0.1,
    });
    expect(out.totalValue).toBe(0.4);
  });

  it("keeps the input (server) order whatever key order the live map has", () => {
    const out = derivePortfolio(
      portfolio(0, [pos("AAPL", 1, 1), pos("MSFT", 1, 1), pos("TSLA", 1, 1)]),
      { TSLA: 3, MSFT: 2, AAPL: 1 },
    );
    expect(out.positions.map((p) => p.ticker)).toEqual(["AAPL", "MSFT", "TSLA"]);
    expect(out.positions.map((p) => p.price)).toEqual([1, 2, 3]); // matched by key, not position
  });

  it("returns null percent when the average cost is zero", () => {
    const out = derivePortfolio(portfolio(0, [pos("FREE", 1, 0)]), { FREE: 5 });
    expect(out.positions[0].pnlPct).toBeNull();
    expect(out.positions[0].pnl).toBe(5);
  });
});
