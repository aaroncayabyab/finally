// frontend/lib/portfolio/derive.ts
// Browser-side valuation that mirrors backend/app/services/valuation.py (PLAN.md §8, UI-08).
// Money is computed exactly on scaled integers (BigInt) and rounded half away from zero.
// Both the browser and backend/app/services/valuation.py compute cost basis and percent
// from the reported 4 dp quantity and avg_cost, and market value from the cent price, so the
// browser shows the same cents as the server for the same prices (review WR-04).
import type { Portfolio, Position } from "@/lib/api/types";

export type LivePosition = Position & {
  /** The live SSE price, else the API's current_price, else null. */
  price: number | null;
  marketValue: number | null;
  pnl: number | null;
  pnlPct: number | null;
  /** Share of the summed market value of priced positions; null when unpriced. */
  weight: number | null;
};

export type LivePortfolio = {
  cash: number;
  /** Null when any position is unpriced (a partial total would understate the account). */
  totalValue: number | null;
  unrealizedPnl: number | null;
  /** Total P&L over total cost basis, in percent (flagged assumption A2). */
  unrealizedPnlPct: number | null;
  /** Sum of the cent cost bases, round2(quantity x avg_cost), of every position. */
  costBasis: number;
  positions: LivePosition[];
};

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);
const Q4 = 10_000; // the wire quantizes quantity and avg_cost to 4 dp
const Q4_SQUARED_OVER_CENTS = BigInt(1_000_000); // (1e4 x 1e4) / 1e2

/** Normalize -0 to 0 so formatting never shows "-$0.00". */
const noNegZero = (x: number): number => (x === 0 ? 0 : x);

/**
 * Round half away from zero to 2 dp on the shortest decimal representation of `x`, like
 * Python's `Decimal(str(x)).quantize(CENT, ROUND_HALF_UP)`: round2(1.005) is 1.01, although the
 * double nearest 1.005 is slightly below it.
 */
export function round2(x: number): number {
  if (!Number.isFinite(x)) return x;
  const abs = Math.abs(x);
  const text = String(abs);
  let rounded: number;
  if (!/e/i.test(text)) rounded = Number(`${Math.round(Number(`${text}e2`))}e-2`);
  else if (abs >= 1) rounded = abs; // >= 1e21: already an integer, no cents to round
  else rounded = Math.round(abs * 100) / 100; // < 1e-6: rounds to 0
  return noNegZero(x < 0 ? -rounded : rounded);
}

/** `x` scaled to an integer count of ten-thousandths (exact for 4-dp wire values). */
const scale4 = (x: number): bigint => BigInt(Math.round(x * Q4));

/** n / d rounded half away from zero, on integers. */
function divRound(n: bigint, d: bigint): bigint {
  const q = n / d; // truncates toward zero
  const r = n % d;
  const absR = r < ZERO ? -r : r;
  const absD = d < ZERO ? -d : d;
  if (absR * TWO < absD) return q;
  return (n < ZERO) !== (d < ZERO) ? q - ONE : q + ONE;
}

/** Cents of a x b, where both are given in ten-thousandths. */
const productCents = (a4: bigint, b4: bigint): bigint => divRound(a4 * b4, Q4_SQUARED_OVER_CENTS);

const dollars = (cents: bigint): number => noNegZero(Number(cents) / 100);

/** round2(num / den x 100) on integers, as a number; null when den is 0. */
function percent(num: bigint, den: bigint): number | null {
  if (den === ZERO) return null;
  return noNegZero(Number(divRound(num * HUNDRED * HUNDRED, den)) / 100);
}

function livePrice(
  position: Position,
  live: Readonly<Record<string, number | null | undefined>>,
): number | null {
  const fromStream = live[position.ticker];
  if (typeof fromStream === "number" && Number.isFinite(fromStream)) return fromStream;
  return position.current_price;
}

/**
 * Value every position at its live price and total the account. Positions keep the input
 * (server) order. An unpriced position keeps its quantity and average cost, its derived fields
 * are null, and so are totalValue, unrealizedPnl and unrealizedPnlPct. With no positions the
 * total equals cash and the P&L is 0.
 */
export function derivePortfolio(
  p: Portfolio,
  live: Readonly<Record<string, number | null | undefined>>,
): LivePortfolio {
  let totalCents: bigint | null = BigInt(Math.round(p.cash_balance * 100));
  let pnlCents: bigint | null = ZERO;
  let costCents = ZERO;
  let pricedCents = ZERO;

  const rows = p.positions.map((position) => {
    const price = livePrice(position, live);
    const qty4 = scale4(position.quantity);
    const avg4 = scale4(position.avg_cost);
    const costBasis = productCents(qty4, avg4);
    costCents += costBasis;
    if (price === null) {
      totalCents = pnlCents = null;
      return { position, price, mv: null, pnl: null, pnlPct: null };
    }
    const price4 = scale4(price);
    const mv = productCents(qty4, price4);
    const pnl = mv - costBasis; // both sides in cents: priced at cost is exactly 0
    pricedCents += mv;
    if (totalCents !== null && pnlCents !== null) {
      totalCents += mv;
      pnlCents += pnl;
    }
    return { position, price, mv, pnl, pnlPct: percent(price4 - avg4, avg4) };
  });

  const positions: LivePosition[] = rows.map(({ position, price, mv, pnl, pnlPct }) => ({
    ...position,
    price,
    marketValue: mv === null ? null : dollars(mv),
    pnl: pnl === null ? null : dollars(pnl),
    pnlPct,
    weight: mv === null ? null : pricedCents === ZERO ? 0 : Number(mv) / Number(pricedCents),
  }));

  const total = totalCents as bigint | null;
  const pnl = pnlCents as bigint | null;
  return {
    cash: p.cash_balance,
    totalValue: total === null ? null : dollars(total),
    unrealizedPnl: pnl === null ? null : dollars(pnl),
    unrealizedPnlPct:
      pnl === null ? null : p.positions.length === 0 ? 0 : percent(pnl, costCents),
    costBasis: dollars(costCents),
    positions,
  };
}
