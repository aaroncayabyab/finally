// frontend/lib/account/actions.ts
// Mutations that mirror the Phase 1 trade, watchlist and reset routes (backend/app/api/
// portfolio.py, watchlist.py). Nothing is applied locally: each mutation ends with a refetch
// (or the reset response), so overlapping actions settle on the latest server state and a
// result is never applied twice (edge UI-08 concurrency). Phase 3 chat actions call the same
// refresh functions.
import { ApiError } from "@/lib/api/client";
import { deleteWatchlist, postReset, postTrade, postWatchlist } from "@/lib/api/endpoints";
import type { Portfolio, TradeRequest, TradeResult, WatchlistEntry } from "@/lib/api/types";
import { normalizeTicker } from "@/lib/validation";

import { refreshHistory, refreshPortfolio, refreshWatchlist, setPortfolio } from "./accountStore";

/** The mutation's response and the tickers it changed (for highlighting them in the UI). */
export type ActionResult<T> = { result: T; changedTickers: string[] };

/**
 * Execute a market order, then refetch portfolio and history. Rejects with the server's
 * ApiError (its detail is shown verbatim) and refetches nothing when the trade is rejected.
 * A failed refetch is recorded on its resource and never rejects.
 */
export async function trade(req: TradeRequest): Promise<ActionResult<TradeResult>> {
  const result = await postTrade(req); // quantity stays a JSON number (RESEARCH Pitfall 4)
  await Promise.all([refreshPortfolio(), refreshHistory()]);
  return { result, changedTickers: [result.ticker] };
}

/** Watch a ticker (normalized as the server does), then refetch the watchlist. */
export async function addTicker(raw: string): Promise<ActionResult<WatchlistEntry>> {
  const result = await postWatchlist(normalizeTicker(raw));
  await refreshWatchlist();
  return { result, changedTickers: [result.ticker] };
}

/** Stop watching a ticker, then refetch the watchlist. A 404 means it is already gone. */
export async function removeTicker(ticker: string): Promise<ActionResult<null>> {
  try {
    await deleteWatchlist(ticker);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
  await refreshWatchlist();
  return { result: null, changedTickers: [ticker] };
}

/**
 * Restore the seeded account: the reset response replaces the portfolio (superseding any
 * refresh in flight), then watchlist and history are refetched. Live price series are kept.
 */
export async function resetAccount(): Promise<ActionResult<Portfolio>> {
  const result = await postReset();
  setPortfolio(result);
  await Promise.all([refreshWatchlist(), refreshHistory()]);
  return { result, changedTickers: [] };
}
