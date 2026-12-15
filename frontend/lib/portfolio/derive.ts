// frontend/lib/portfolio/derive.ts
// Skeleton for the RED step: the contract types with no behavior yet.
import type { Portfolio, Position } from "@/lib/api/types";

export type LivePosition = Position & {
  price: number | null;
  marketValue: number | null;
  pnl: number | null;
  pnlPct: number | null;
  weight: number | null;
};

export type LivePortfolio = {
  cash: number;
  totalValue: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
  costBasis: number;
  positions: LivePosition[];
};

export function round2(x: number): number {
  return Number.NaN + x;
}

export function derivePortfolio(
  p: Portfolio,
  live: Readonly<Record<string, number | null | undefined>>,
): LivePortfolio {
  void live;
  return {
    cash: Number.NaN,
    totalValue: Number.NaN,
    unrealizedPnl: Number.NaN,
    unrealizedPnlPct: Number.NaN,
    costBasis: Number.NaN,
    positions: p.positions.map((x) => ({
      ...x,
      price: Number.NaN,
      marketValue: Number.NaN,
      pnl: Number.NaN,
      pnlPct: Number.NaN,
      weight: Number.NaN,
    })),
  };
}
