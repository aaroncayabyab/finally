// frontend/lib/portfolio/heatmap.ts
// Heatmap color scale and frozen treemap layout (PFUI-01). Contract skeleton; implemented in GREEN.
import { createStore } from "zustand/vanilla";

import type { LivePosition } from "./derive";

export const HEAT_CLAMP_PCT = 5;

export type HeatLayout = {
  tickers: string[];
  sizes: Record<string, number>;
  version: number;
};

export function heatColor(pct: number | null): string {
  void pct;
  return "var(--color-heat-0)";
}

export function computeSizes(positions: readonly LivePosition[]): {
  tickers: string[];
  sizes: Record<string, number>;
} {
  void positions;
  return { tickers: [], sizes: {} };
}

export const heatLayoutStore = createStore<HeatLayout>()(() => ({
  tickers: [],
  sizes: {},
  version: 0,
}));

export function startHeatLayout(): () => void {
  return () => {};
}
