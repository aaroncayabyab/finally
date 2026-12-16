// frontend/features/pnl/PnlChart.test.tsx
// The P&L chart (PFUI-02, 02-UI-SPEC "P&L chart"): loading, error and short-history states, the
// change since the first plotted point, the plotted, break and isolated-dot counts and the 60 s
// history refresh.
// Charts render at 0x0 in jsdom, so attributes and text are asserted, not geometry.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PnlChart } from "@/features/pnl/PnlChart";
import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import type { Portfolio, Snapshot } from "@/lib/api/types";
import { HISTORY_REFRESH_MS } from "@/lib/chartTiming";
import { marketStore } from "@/lib/market/marketStore";
import { mockApi } from "@/testing/mockApi";

const T0 = Date.parse("2026-12-15T15:00:00.000Z");

const snap = (t: number, v: number): Snapshot => ({
  total_value: v,
  recorded_at: new Date(t).toISOString(),
});

const cashOnly = (cash: number): Portfolio => ({
  cash_balance: cash,
  total_value: cash,
  unrealized_pnl: 0,
  positions: [],
});

/** A holding with no price anywhere, so the live total is unknown. */
const UNPRICED: Portfolio = {
  cash_balance: 9_000,
  total_value: null,
  unrealized_pnl: null,
  positions: [
    {
      ticker: "ZZZZ",
      quantity: 1,
      avg_cost: 100,
      current_price: null,
      market_value: null,
      unrealized_pnl: null,
      unrealized_pnl_percent: null,
    },
  ],
};

function seed(history: Snapshot[] | null, portfolio: Portfolio | null, lastTickAt = T0 + 200_000) {
  accountStore.setState({
    history:
      history === null
        ? { data: null, status: "loading", error: null }
        : { data: history, status: "ready", error: null },
    portfolio:
      portfolio === null
        ? { data: null, status: "loading", error: null }
        : { data: portfolio, status: "ready", error: null },
  });
  marketStore.setState({
    firstTickAt: T0 + 100_000,
    lastTickAt,
    status: "connected",
    epoch: 1,
  });
}

const THREE = [snap(T0, 10_000), snap(T0 + 60_000, 10_010), snap(T0 + 120_000, 10_020)];

const panel = () => screen.getByTestId("pnl-chart");

describe("PnlChart", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the plot skeleton while history loads", () => {
    seed(null, cashOnly(10_000));
    render(<PnlChart />);

    expect(panel()).toHaveTextContent("Portfolio value");
    expect(panel().querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the history error with Retry when the first load failed", async () => {
    const api = mockApi({
      "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    });
    seed(null, cashOnly(10_000));
    accountStore.setState({ history: { data: null, status: "error", error: "boom" } });
    render(<PnlChart />);

    expect(
      screen.getByText("Couldn't load portfolio history. Retry, or wait for the next update."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /api/portfolio/history"]),
    );
  });

  it("shows History builds every minute. with one stored snapshot", () => {
    seed([snap(T0, 10_000)], cashOnly(10_000));
    render(<PnlChart />);

    expect(screen.getByText("History builds every minute.")).toBeInTheDocument();
  });

  it("shows the short-history caption with no stored snapshot, drawing from the first tick", () => {
    seed([], cashOnly(10_000));
    render(<PnlChart />);

    expect(screen.getByText("History builds every minute.")).toBeInTheDocument();
    expect(panel()).toHaveAttribute("data-points", "2");
  });

  it("hides the short-history caption with three stored snapshots", () => {
    seed(THREE, cashOnly(10_025));
    render(<PnlChart />);

    expect(screen.queryByText("History builds every minute.")).toBeNull();
  });

  it("shows the change since the first plotted point as signed money and percent", () => {
    seed(THREE, cashOnly(10_025));
    render(<PnlChart />);

    const change = screen.getByTestId("pnl-change");
    expect(change).toHaveTextContent("▲ +$25.00");
    expect(change).toHaveTextContent("▲ +0.25%");
    expect(panel()).toHaveAttribute("data-trend", "up");
    expect(
      screen.getByRole("img", { name: "Portfolio value over time, now $10,025.00" }),
    ).toBeInTheDocument();
  });

  it("colors the chart down when the live total is below the first point", () => {
    seed(THREE, cashOnly(9_990));
    render(<PnlChart />);

    expect(panel()).toHaveAttribute("data-trend", "down");
    expect(screen.getByTestId("pnl-change")).toHaveTextContent("▼ −$10.00");
  });

  it("shows a dash for the change and omits the tail when the live total is null", () => {
    seed(THREE, UNPRICED);
    render(<PnlChart />);

    expect(screen.getByTestId("pnl-change")).toHaveTextContent("—");
    expect(panel()).toHaveAttribute("data-points", "3");
  });

  it("counts only non-null points in data-points", () => {
    // 10 minutes between the first two snapshots: one null gap point, not counted.
    seed(
      [snap(T0, 10_000), snap(T0 + 600_000, 10_010), snap(T0 + 660_000, 10_020)],
      cashOnly(10_025),
      T0 + 700_000,
    );
    render(<PnlChart />);

    expect(panel()).toHaveAttribute("data-points", "4");
    expect(panel()).toHaveAttribute("data-breaks", "1");
  });

  it("draws a 3-day, 500-point history without breaks", () => {
    // GET /api/portfolio/history downsamples to 500 points evenly by time: about 8.7 minutes apart.
    const span = 3 * 86_400_000;
    const history = Array.from({ length: 500 }, (_, k) =>
      snap(T0 - span + (span * k) / 499, 10_000 + k),
    );
    seed(history, cashOnly(10_500), T0 + 30_000);
    render(<PnlChart />);

    expect(panel()).toHaveAttribute("data-breaks", "0");
    expect(panel()).toHaveAttribute("data-points", "501");
    expect(panel()).toHaveAttribute("data-isolated", "0");
  });

  it("draws a snapshot stranded before an outage as an isolated dot", () => {
    seed([snap(T0 - 3 * 3_600_000, 10_000), snap(T0 - 60_000, 10_010)], cashOnly(10_020), T0);
    render(<PnlChart />);

    expect(panel()).toHaveAttribute("data-breaks", "1");
    expect(panel()).toHaveAttribute("data-isolated", "1");
  });

  it("draws the only snapshot as an isolated dot when the live total is unknown", () => {
    seed([snap(T0, 10_000)], UNPRICED);
    render(<PnlChart />);

    expect(panel()).toHaveAttribute("data-points", "1");
    expect(panel()).toHaveAttribute("data-isolated", "1");
  });

  it("refetches history every HISTORY_REFRESH_MS and stops after unmount", async () => {
    vi.useFakeTimers();
    const api = mockApi({
      "GET /api/portfolio/history": { status: 200, body: { snapshots: THREE } },
    });
    seed(THREE, cashOnly(10_025));
    const { unmount } = render(<PnlChart />);
    const historyCalls = () => api.calls.filter((c) => c.path === "/api/portfolio/history").length;

    expect(historyCalls()).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HISTORY_REFRESH_MS);
    });
    expect(historyCalls()).toBe(1);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HISTORY_REFRESH_MS * 2);
    });
    expect(historyCalls()).toBe(1);
  });
});
