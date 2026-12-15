import type { Portfolio, PriceUpdate } from "./types";

export interface LivePosition {
  ticker: string;
  quantity: number;
  avgCost: number;
  price: number | null;
  marketValue: number | null;
  pnl: number | null;
  pnlPercent: number | null;
}

export interface LivePortfolio {
  cash: number;
  totalValue: number;
  positionsValue: number;
  unrealizedPnl: number;
  costBasis: number;
  positions: LivePosition[];
}

type PriceLookup = (ticker: string) => PriceUpdate | undefined;

/**
 * Values the portfolio from the live stream. Cash and positions come from
 * GET /api/portfolio; prices from the stream, falling back to the price the
 * backend returned. A position with no price at all counts at its cost basis in
 * the total (matching the backend) and shows null price and P&L.
 */
export function computeLivePortfolio(
  portfolio: Portfolio | null,
  lookup: PriceLookup,
): LivePortfolio | null {
  if (!portfolio) return null;
  let positionsValue = 0;
  let unrealizedPnl = 0;
  let costBasis = 0;
  const positions = portfolio.positions.map((pos): LivePosition => {
    const price = lookup(pos.ticker)?.price ?? pos.current_price ?? null;
    const cost = pos.quantity * pos.avg_cost;
    costBasis += cost;
    if (price === null) {
      positionsValue += cost;
      return {
        ticker: pos.ticker,
        quantity: pos.quantity,
        avgCost: pos.avg_cost,
        price: null,
        marketValue: null,
        pnl: null,
        pnlPercent: null,
      };
    }
    const marketValue = pos.quantity * price;
    const pnl = marketValue - cost;
    positionsValue += marketValue;
    unrealizedPnl += pnl;
    return {
      ticker: pos.ticker,
      quantity: pos.quantity,
      avgCost: pos.avg_cost,
      price,
      marketValue,
      pnl,
      pnlPercent: cost > 0 ? (pnl / cost) * 100 : 0,
    };
  });
  return {
    cash: portfolio.cash_balance,
    totalValue: portfolio.cash_balance + positionsValue,
    positionsValue,
    unrealizedPnl,
    costBasis,
    positions,
  };
}

/** Daily change % against the session reference price. */
export function changePercent(price: number | null | undefined, reference: number | null | undefined) {
  if (price == null || reference == null || reference === 0) return null;
  return ((price - reference) / reference) * 100;
}
