// frontend/features/perf.spike.test.tsx
// Opt-in Recharts performance spike (RESEARCH Pitfall 12, assumptions A4 and A5): the main chart,
// the heatmap and the watchlist, each inside a React Profiler, fed 600 full-state events at the
// simulator's 2 Hz (5 minutes, a full ring buffer for the selected ticker). It prints the median
// and 95th percentile commit cost per profiler; lib/chartTiming.ts records the result.
//
// Run: FINALLY_PERF=1 npm --prefix frontend test -- features/perf.spike.test.tsx
//
// jsdom has no paint or layout, and React runs its development build here, so the figures are an
// upper bound on scripting cost and a lower bound on nothing: confirm in a real browser with the
// React DevTools Profiler. The test asserts only that every profiler committed, so a slow machine
// cannot fail the build.
import { act, render } from "@testing-library/react";
import { Profiler, type ProfilerOnRenderCallback } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { MainChart } from "@/features/chart/MainChart";
import { Heatmap } from "@/features/heatmap/Heatmap";
import { WatchlistPanel } from "@/features/watchlist/WatchlistPanel";
import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import type { Portfolio, PriceRow, WatchlistEntry } from "@/lib/api/types";
import {
  HEAT_COLOR_MS,
  MAIN_CHART_THROTTLE_MS,
  TREEMAP_RELAYOUT_MS,
} from "@/lib/chartTiming";
import { applyEvent, marketStore } from "@/lib/market/marketStore";
import { heatLayoutStore } from "@/lib/portfolio/heatmap";
import { _resetSelectionForTests, selectTicker } from "@/lib/ui/selectionStore";

const STEPS = 600;
const STEP_MS = 500; // the simulator's ~2 Hz
const T0 = Date.parse("2026-12-15T15:30:00.000Z");

const WATCHLIST: Record<string, number> = {
  AAPL: 190,
  GOOGL: 175,
  MSFT: 420,
  AMZN: 185,
  TSLA: 250,
  NVDA: 500,
  META: 480,
  JPM: 200,
  V: 280,
  NFLX: 650,
};
const HELD = ["AAPL", "MSFT", "TSLA", "NVDA", "JPM"];

/** Element sizes jsdom cannot compute: the main chart's plot and the heatmap's plot. */
const CHART_SIZE = { width: 900, height: 268 };
const HEAT_SIZE = { width: 600, height: 240 };

/** Reports the heatmap plot size, which useElementSize reads from the observer entry. */
class SizedResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    const entry = { target, contentRect: HEAT_SIZE } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }
  unobserve(): void {}
  disconnect(): void {}
}

/** Deterministic pseudo-random walk (LCG), so every run sees the same price path. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function median(values: number[]): number {
  return percentile(values, 50);
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

const fmt = (ms: number) => `${ms.toFixed(2)} ms`;

describe.skipIf(!process.env.FINALLY_PERF)("perf spike: 2 Hz with 600 points", () => {
  const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");

  beforeAll(() => {
    // Recharts' responsive charts read clientWidth/clientHeight of their container.
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get: () => CHART_SIZE.width,
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => CHART_SIZE.height,
    });
  });

  afterAll(() => {
    if (clientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
    if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
    vi.useRealTimers();
  });

  it("measures commit cost for the main chart, heatmap and watchlist", () => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", SizedResizeObserver);
    _resetAccountForTests();
    _resetSelectionForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    heatLayoutStore.setState(heatLayoutStore.getInitialState(), true);

    const tickers = Object.keys(WATCHLIST);
    const watchlist: WatchlistEntry[] = tickers.map((ticker) => ({
      ticker,
      price: WATCHLIST[ticker],
      previous_price: WATCHLIST[ticker],
      reference_price: WATCHLIST[ticker],
    }));
    const portfolio: Portfolio = {
      cash_balance: 2500,
      total_value: null,
      unrealized_pnl: null,
      positions: HELD.map((ticker, i) => ({
        ticker,
        quantity: 2 + i * 3,
        avg_cost: WATCHLIST[ticker] * (0.97 + i * 0.015),
        current_price: null,
        market_value: null,
        unrealized_pnl: null,
        unrealized_pnl_percent: null,
      })),
    };
    accountStore.setState({
      watchlist: { data: watchlist, status: "ready", error: null },
      portfolio: { data: portfolio, status: "ready", error: null },
      history: { data: [], status: "ready", error: null },
    });
    selectTicker("AAPL");

    const ids = ["main", "heatmap", "watchlist"] as const;
    type Id = (typeof ids)[number];
    const commits: Record<Id, number[]> = { main: [], heatmap: [], watchlist: [] };
    /** Total commit time per profiler for the current step (one SSE event plus its timers). */
    let stepCost: Record<Id, number> = { main: 0, heatmap: 0, watchlist: 0 };
    const onRender: ProfilerOnRenderCallback = (id, _phase, actualDuration) => {
      commits[id as Id].push(actualDuration);
      stepCost[id as Id] += actualDuration;
    };
    let relayoutPending = false;
    const stopCounting = heatLayoutStore.subscribe(() => {
      relayoutPending = true;
    });

    const { container } = render(
      <>
        <Profiler id="main" onRender={onRender}>
          <MainChart />
        </Profiler>
        <Profiler id="heatmap" onRender={onRender}>
          <Heatmap />
        </Profiler>
        <Profiler id="watchlist" onRender={onRender}>
          <WatchlistPanel />
        </Profiler>
      </>,
    );

    // Every ticker moves on every step, as the simulator does.
    const random = lcg(42);
    const prices = { ...WATCHLIST };
    const rows = (step: number): PriceRow[] =>
      tickers.map((ticker) => {
        const previous = prices[ticker];
        const price = Math.round(previous * (1 + (random() - 0.5) * 0.004) * 100) / 100;
        prices[ticker] = price;
        return {
          ticker,
          price,
          previous_price: previous,
          reference_price: WATCHLIST[ticker],
          direction: price > previous ? "up" : price < previous ? "down" : "flat",
          timestamp: new Date(T0 + step * STEP_MS).toISOString(),
        };
      });

    // Warm-up excluded: mount and the first events (skeleton to content) are not steady state.
    for (let step = 0; step < 2; step += 1) {
      act(() => {
        applyEvent(rows(step), { baseline: step === 0 });
        vi.advanceTimersByTime(STEP_MS);
      });
    }
    for (const id of ids) commits[id] = [];

    const perStep: Record<Id, number[]> = { main: [], heatmap: [], watchlist: [] };
    const relayoutSteps: number[] = [];
    for (let step = 2; step < STEPS; step += 1) {
      stepCost = { main: 0, heatmap: 0, watchlist: 0 };
      relayoutPending = false;
      act(() => {
        applyEvent(rows(step));
        vi.advanceTimersByTime(STEP_MS);
      });
      for (const id of ids) perStep[id].push(stepCost[id]);
      if (relayoutPending) relayoutSteps.push(stepCost.heatmap);
    }
    stopCounting();

    // The measurement is only meaningful if the charts really drew their data.
    expect(marketStore.getState().series.AAPL).toHaveLength(STEPS);
    expect(container.querySelector('[data-testid="main-chart"]')).toHaveAttribute(
      "data-state",
      "ready",
    );
    const curve = container.querySelector(".recharts-area-curve")?.getAttribute("d") ?? "";
    const drawnPoints = (curve.match(/L/g)?.length ?? 0) + 1;
    expect(drawnPoints).toBeGreaterThan(STEPS - 10);
    expect(container.querySelectorAll('[data-testid^="heatmap-tile-"]')).toHaveLength(HELD.length);

    const line = (label: string, values: number[]) =>
      `  ${label}: n=${values.length}, median ${fmt(median(values))}, ` +
      `p95 ${fmt(percentile(values, 95))}, max ${fmt(Math.max(...values))}`;
    const changed = (values: number[]) => values.filter((v) => v > 0.05);
    console.info(
      [
        `perf spike: ${STEPS} events at ${STEP_MS} ms, ${tickers.length} tickers, ` +
          `${HELD.length} positions, ${drawnPoints} points drawn; ` +
          `MAIN_CHART_THROTTLE_MS=${MAIN_CHART_THROTTLE_MS}, HEAT_COLOR_MS=${HEAT_COLOR_MS}, ` +
          `TREEMAP_RELAYOUT_MS=${TREEMAP_RELAYOUT_MS}`,
        "per commit:",
        ...ids.map((id) => line(id, commits[id])),
        "per step (sum of the step's commits):",
        ...ids.map((id) => line(id, perStep[id])),
        "per step with real work (sum > 0.05 ms):",
        ...ids.map((id) => line(id, changed(perStep[id]))),
        line("heatmap relayout steps", relayoutSteps),
        `  watchlist per row (step median / ${tickers.length} rows): ` +
          fmt(median(perStep.watchlist) / tickers.length),
      ].join("\n"),
    );

    for (const id of ids) expect(commits[id].length).toBeGreaterThan(0);
  }, 300_000);
});
