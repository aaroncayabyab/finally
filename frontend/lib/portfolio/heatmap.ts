// frontend/lib/portfolio/heatmap.ts
// Heatmap color scale and frozen treemap layout (PFUI-01, RESEARCH Pattern 5). Tile colors follow
// live P&L; tile sizes come from a snapshot that changes only on a portfolio refetch, when a held
// ticker gains or loses its price, or every TREEMAP_RELAYOUT_MS, so tiles never reorder per tick.
import { createStore } from "zustand/vanilla";

import { accountStore } from "@/lib/account/accountStore";
import type { Portfolio } from "@/lib/api/types";
import { TREEMAP_RELAYOUT_MS } from "@/lib/chartTiming";
import { marketStore } from "@/lib/market/marketStore";

import { derivePortfolio, type LivePosition } from "./derive";

/** P&L % at which a tile reaches its full profit or loss color (02-UI-SPEC "Portfolio heatmap"). */
export const HEAT_CLAMP_PCT = 5;

const HEAT_ZERO = "var(--color-heat-0)";

/**
 * The tile fill for an unrealized P&L %: a linear OKLab mix from the neutral token toward the
 * profit or loss pole, clamped at ±HEAT_CLAMP_PCT. Null or 0% (to one decimal of the mix) is the
 * neutral token itself.
 */
export function heatColor(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return HEAT_ZERO;
  const clamped = Math.max(-HEAT_CLAMP_PCT, Math.min(HEAT_CLAMP_PCT, pct));
  const mix = Math.round((Math.abs(clamped) / HEAT_CLAMP_PCT) * 1000) / 10;
  if (mix === 0) return HEAT_ZERO;
  const pole = clamped > 0 ? "var(--color-heat-up)" : "var(--color-heat-down)";
  return `color-mix(in oklab, ${HEAT_ZERO}, ${pole} ${mix}%)`;
}

export type HeatSizes = { tickers: string[]; sizes: Record<string, number> };

/** Tickers in input (server) order with their market values; unpriced or zero-value ones are left out. */
export function computeSizes(positions: readonly LivePosition[]): HeatSizes {
  const tickers: string[] = [];
  const sizes: Record<string, number> = {};
  for (const p of positions) {
    const value = p.marketValue;
    if (value === null || !Number.isFinite(value) || value <= 0) continue;
    tickers.push(p.ticker);
    sizes[p.ticker] = value;
  }
  return { tickers, sizes };
}

export type HeatLayout = HeatSizes & {
  /** Increments on every write, so consumers can tell a relayout from a color update. */
  version: number;
};

export const heatLayoutStore = createStore<HeatLayout>()(() => ({
  tickers: [],
  sizes: {},
  version: 0,
}));

// --- recompute ---

function livePrices(): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const [ticker, row] of Object.entries(marketStore.getState().prices)) {
    prices[ticker] = row.price;
  }
  return prices;
}

function sameLayout(a: HeatSizes, b: HeatSizes): boolean {
  if (a.tickers.length !== b.tickers.length) return false;
  return a.tickers.every((t, i) => t === b.tickers[i] && a.sizes[t] === b.sizes[t]);
}

function recompute(): void {
  const portfolio = accountStore.getState().portfolio.data;
  const next = portfolio
    ? computeSizes(derivePortfolio(portfolio, livePrices()).positions)
    : { tickers: [], sizes: {} };
  const current = heatLayoutStore.getState();
  if (sameLayout(current, next)) return;
  heatLayoutStore.setState({ ...next, version: current.version + 1 });
}

/** The held tickers that currently have a live or server price, as one comparable key. */
function pricedKey(portfolio: Portfolio | null): string {
  if (!portfolio) return "";
  const prices = marketStore.getState().prices;
  return portfolio.positions
    .filter((p) => prices[p.ticker] !== undefined || p.current_price !== null)
    .map((p) => p.ticker)
    .join(",");
}

/**
 * Keep heatLayoutStore current until the returned cleanup runs: once now, whenever the portfolio
 * data object changes (a refetch, trade or reset), whenever a held ticker gains or loses its
 * price, and every TREEMAP_RELAYOUT_MS. Ordinary price ticks never write the store.
 */
export function startHeatLayout(): () => void {
  recompute();
  let priced = pricedKey(accountStore.getState().portfolio.data);
  const stopAccount = accountStore.subscribe((state, prev) => {
    if (state.portfolio.data === prev.portfolio.data) return;
    priced = pricedKey(state.portfolio.data);
    recompute();
  });
  const stopMarket = marketStore.subscribe((state, prev) => {
    if (state.prices === prev.prices) return;
    const next = pricedKey(accountStore.getState().portfolio.data);
    if (next === priced) return;
    priced = next;
    recompute();
  });
  const timer = setInterval(recompute, TREEMAP_RELAYOUT_MS);
  return () => {
    stopAccount();
    stopMarket();
    clearInterval(timer);
  };
}
