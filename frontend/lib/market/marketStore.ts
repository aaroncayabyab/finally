// frontend/lib/market/marketStore.ts
// Live prices from GET /api/stream/prices (backend/app/market/stream.py), held outside React.
// One store update per SSE event; unchanged tickers keep their row object and series array,
// so a component bound to one ticker re-renders only when that ticker changes (UI-03).
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import type { Direction, PriceRow } from "@/lib/api/types";

import { appendCapped, type Point } from "./series";

export type ConnStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export type MarketState = {
  /** The latest full-state event, by ticker. A ticker absent from the event is absent here. */
  prices: Record<string, PriceRow>;
  /** Prices received since page load, capped per ticker (SERIES_CAPACITY). */
  series: Record<string, readonly Point[]>;
  status: ConnStatus;
  /** Increments with the first event after every open: that event is a baseline, not a tick. */
  epoch: number;
  /** Number of store updates applied from SSE events. */
  tick: number;
  /** The stream has delivered at least one event, even an empty one (review WR-03). Never reset. */
  received: boolean;
  /** Epoch ms of the newest timestamp in the first event that held a valid row, then fixed. */
  firstTickAt: number | null;
  /** Epoch ms of the newest timestamp in the latest event. */
  lastTickAt: number | null;
};

const initialState: MarketState = {
  prices: {},
  series: {},
  status: "connecting",
  epoch: 0,
  tick: 0,
  received: false,
  firstTickAt: null,
  lastTickAt: null,
};

export const marketStore = createStore<MarketState>()(() => initialState);

const DIRECTIONS: readonly Direction[] = ["up", "down", "flat"];

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A clean PriceRow from untrusted SSE data, or null when a required field is unusable. */
function parseRow(raw: unknown): { row: PriceRow; t: number } | null {
  if (raw === null || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.ticker !== "string" || r.ticker === "") return null;
  if (!isFiniteNumber(r.price) || !isFiniteNumber(r.previous_price)) return null;
  if (!isFiniteNumber(r.reference_price) || typeof r.timestamp !== "string") return null;
  const t = Date.parse(r.timestamp);
  if (Number.isNaN(t)) return null;
  const direction = DIRECTIONS.includes(r.direction as Direction)
    ? (r.direction as Direction)
    : r.price > r.previous_price
      ? "up"
      : r.price < r.previous_price
        ? "down"
        : "flat";
  return {
    row: {
      ticker: r.ticker,
      price: r.price,
      previous_price: r.previous_price,
      reference_price: r.reference_price,
      direction,
      timestamp: r.timestamp,
    },
    t,
  };
}

/**
 * Apply one SSE event (the full current state) in a single store update.
 * Invalid rows are dropped. A row whose timestamp and price are unchanged keeps its previous
 * object; a point is appended to a ticker's series only when its timestamp changed. With
 * `baseline` the epoch increments in the same update. The first event ever always writes, even
 * an empty one, so `received` records that the stream delivered something. After that, nothing
 * is written when the event changes nothing and is not a baseline.
 */
export function applyEvent(rows: unknown[], opts: { baseline?: boolean } = {}): void {
  const baseline = opts.baseline === true;
  const state = marketStore.getState();
  const prevPrices = state.prices;
  const prevSeries = state.series;
  const prices: Record<string, PriceRow> = {};
  let series = prevSeries;
  let changed = false;
  let newest: number | null = null;

  for (const raw of rows) {
    const parsed = parseRow(raw);
    if (!parsed || parsed.row.ticker in prices) continue; // invalid, or a repeated ticker
    const { row, t } = parsed;
    if (newest === null || t > newest) newest = t;
    const old = prevPrices[row.ticker];
    if (old && old.timestamp === row.timestamp && old.price === row.price) {
      prices[row.ticker] = old;
      continue;
    }
    prices[row.ticker] = row;
    changed = true;
    if (!old || old.timestamp !== row.timestamp) {
      if (series === prevSeries) series = { ...prevSeries };
      series[row.ticker] = appendCapped(prevSeries[row.ticker], { t, v: row.price });
    }
  }

  for (const ticker of Object.keys(prevPrices)) {
    if (ticker in prices) continue;
    changed = true; // full-state semantics: a ticker missing from the event is gone
    if (ticker in series) {
      if (series === prevSeries) series = { ...prevSeries };
      delete series[ticker];
    }
  }

  if (!changed && !baseline && state.received) return;

  marketStore.setState({
    prices: changed ? prices : prevPrices,
    series,
    tick: state.tick + 1,
    epoch: baseline ? state.epoch + 1 : state.epoch,
    received: true,
    firstTickAt: state.firstTickAt ?? newest,
    lastTickAt: newest ?? state.lastTickAt,
  });
}

export function setStatus(status: ConnStatus): void {
  if (marketStore.getState().status !== status) marketStore.setState({ status });
}

export function usePrice(ticker: string): PriceRow | undefined {
  return useStore(marketStore, (s) => s.prices[ticker]);
}

export function useSeries(ticker: string): readonly Point[] | undefined {
  return useStore(marketStore, (s) => s.series[ticker]);
}

export function useConnStatus(): ConnStatus {
  return useStore(marketStore, (s) => s.status);
}

export function useEpoch(): number {
  return useStore(marketStore, (s) => s.epoch);
}

/** True once the stream has delivered any event, including an empty `{"prices": []}`. */
export function useStreamReceived(): boolean {
  return useStore(marketStore, (s) => s.received);
}
