import { describe, expect, it } from "vitest";
import { RingBuffer } from "@/lib/ringBuffer";
import { PriceStore } from "@/lib/priceStore";
import { changePercent, computeLivePortfolio } from "@/lib/portfolio";
import { buildPnlSeries } from "@/components/PnlChart";
import { pnlColor } from "@/components/Heatmap";
import { validateTrade } from "@/components/TradeBar";
import { isValidTicker } from "@/lib/ticker";
import { fmtPct, fmtSigned, fmtUsd } from "@/lib/format";
import type { Portfolio, PriceUpdate } from "@/lib/types";

const tick = (ticker: string, price: number, ts: string, ref = 100): PriceUpdate => ({
  ticker,
  price,
  previous_price: price,
  reference_price: ref,
  direction: "flat",
  timestamp: ts,
});

describe("RingBuffer", () => {
  it("keeps the most recent items up to capacity, oldest first", () => {
    const b = new RingBuffer<number>(3);
    [1, 2, 3, 4, 5].forEach((n) => b.push(n));
    expect(b.toArray()).toEqual([3, 4, 5]);
    expect(b.size).toBe(3);
    expect(b.last()).toBe(5);
  });
});

describe("PriceStore", () => {
  it("stores the latest price and adds a point only for new timestamps", () => {
    const s = new PriceStore(600);
    s.ingest([tick("AAPL", 190, "2026-12-11T15:30:00.000Z")]);
    s.ingest([tick("AAPL", 190, "2026-12-11T15:30:00.000Z")]); // resend of same state
    s.ingest([tick("AAPL", 191, "2026-12-11T15:30:00.500Z")]);
    expect(s.get("AAPL")?.price).toBe(191);
    expect(s.getHistory("AAPL").map((p) => p.p)).toEqual([190, 191]);
  });

  it("caps history at its capacity", () => {
    const s = new PriceStore(5);
    for (let i = 0; i < 12; i++) s.ingest([tick("X", i, new Date(1_000_000 + i * 500).toISOString())]);
    expect(s.getHistory("X").map((p) => p.p)).toEqual([7, 8, 9, 10, 11]);
  });

  it("notifies subscribers and bumps the version", () => {
    const s = new PriceStore();
    let calls = 0;
    const unsub = s.subscribe(() => calls++);
    s.ingest([tick("A", 1, "2026-01-01T00:00:00Z")]);
    unsub();
    s.ingest([tick("A", 2, "2026-01-01T00:00:01Z")]);
    expect(calls).toBe(1);
    expect(s.getVersion()).toBe(2);
  });
});

describe("computeLivePortfolio", () => {
  const portfolio: Portfolio = {
    cash_balance: 8100,
    total_value: 10000,
    unrealized_pnl: 0,
    positions: [
      { ticker: "AAPL", quantity: 10, avg_cost: 190, current_price: 190, market_value: 1900, unrealized_pnl: 0, unrealized_pnl_percent: 0 },
      { ticker: "NEW", quantity: 2, avg_cost: 50, current_price: null, market_value: null, unrealized_pnl: null, unrealized_pnl_percent: null },
    ],
  };

  it("values positions from live prices and cash", () => {
    const live = computeLivePortfolio(portfolio, (t) => (t === "AAPL" ? tick("AAPL", 192.5, "x") : undefined))!;
    const aapl = live.positions[0];
    expect(aapl.marketValue).toBeCloseTo(1925);
    expect(aapl.pnl).toBeCloseTo(25);
    expect(aapl.pnlPercent).toBeCloseTo(1.3158, 3);
    // NEW has no price: shown as null, counted at cost in the total.
    expect(live.positions[1].price).toBeNull();
    expect(live.positions[1].pnl).toBeNull();
    expect(live.totalValue).toBeCloseTo(8100 + 1925 + 100);
    expect(live.unrealizedPnl).toBeCloseTo(25);
  });

  it("falls back to the backend price, and handles losses", () => {
    const p = { ...portfolio, positions: [{ ...portfolio.positions[0], current_price: 180 }] };
    const live = computeLivePortfolio(p, () => undefined)!;
    expect(live.positions[0].pnl).toBeCloseTo(-100);
    expect(live.totalValue).toBeCloseTo(8100 + 1800);
  });

  it("returns null before the portfolio loads", () => {
    expect(computeLivePortfolio(null, () => undefined)).toBeNull();
  });
});

describe("helpers", () => {
  it("computes daily change % against the reference price", () => {
    expect(changePercent(192.5, 190)).toBeCloseTo(1.3158, 3);
    expect(changePercent(null, 190)).toBeNull();
    expect(changePercent(1, 0)).toBeNull();
  });

  it("formats money and percents", () => {
    expect(fmtUsd(10000)).toBe("$10,000.00");
    expect(fmtSigned(-25)).toBe("−$25.00");
    expect(fmtPct(1.316)).toBe("+1.32%");
    expect(fmtUsd(null)).toBe("—");
  });

  it("validates tickers and trades like the backend", () => {
    expect(isValidTicker("brk.b")).toBe(true);
    expect(isValidTicker("TOOLONG")).toBe(false);
    expect(validateTrade("AAPL", "1.5")).toBeNull();
    expect(validateTrade("AAPL", "0")).toMatch(/greater than 0/);
    expect(validateTrade("AAPL", "1.23456")).toMatch(/4 decimal/);
    expect(validateTrade("123", "1")).toMatch(/valid ticker/);
  });

  it("builds the P&L series with the live total as the last point", () => {
    const s = buildPnlSeries(
      [
        { total_value: 10010, recorded_at: "2026-12-11T15:31:00Z" },
        { total_value: 10000, recorded_at: "2026-12-11T15:30:00Z" },
      ],
      10025,
      Date.parse("2026-12-11T15:32:00Z"),
    );
    expect(s.map((p) => p.v)).toEqual([10000, 10010, 10025]);
    expect(s[2].t).toBe(Date.parse("2026-12-11T15:32:00Z"));
    // Live point always lands after the last snapshot, even with no tick yet.
    const s2 = buildPnlSeries([{ total_value: 1, recorded_at: "2026-12-11T15:30:00Z" }], 2, 0);
    expect(s2[1].t).toBeGreaterThan(s2[0].t);
  });

  it("colors heatmap tiles green for profit and red for loss", () => {
    const [ur, ug] = pnlColor(3).match(/\d+/g)!.map(Number);
    const [dr, dg] = pnlColor(-3).match(/\d+/g)!.map(Number);
    expect(ug).toBeGreaterThan(ur);
    expect(dr).toBeGreaterThan(dg);
    expect(pnlColor(0)).toBe(pnlColor(null));
  });
});
