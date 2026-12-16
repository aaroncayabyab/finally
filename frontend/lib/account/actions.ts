// frontend/lib/account/actions.ts
// Mutations that mirror the Phase 1 trade, watchlist and reset routes (backend/app/api/
// portfolio.py, watchlist.py). Nothing is applied locally: each mutation ends with a refetch
// (or the reset response), so overlapping actions settle on the latest server state and a
// result is never applied twice (edge UI-08 concurrency). `removeTicker` also hands the
// selection to the row that took the removed row's place (MKT-04). Phase 3 chat actions call the
// same refresh functions.
import { ApiError } from "@/lib/api/client";
import { deleteWatchlist, postReset, postTrade, postWatchlist } from "@/lib/api/endpoints";
import type { Portfolio, TradeRequest, TradeResult, WatchlistEntry } from "@/lib/api/types";
import { clearChat } from "@/lib/chat/chatStore";
import { moveSelection, selectionAfterRemoval, selectionStore } from "@/lib/ui/selectionStore";
import { normalizeTicker } from "@/lib/validation";

import {
  accountStore,
  refreshHistory,
  refreshPortfolio,
  refreshWatchlist,
  setPortfolio,
} from "./accountStore";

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

/**
 * Stop watching a ticker, then refetch the watchlist. A 404 means it is already gone.
 *
 * When the removed ticker is selected, the selection moves to the row that took its place
 * (else the new first row, else the first position) before the refetch. The Workstation's
 * reconcile runs on that refetch and would otherwise fall back to the first row (review WR-01).
 * The target comes from the order the user was looking at, and a selection the user changed
 * while the DELETE was in flight is kept. A failed DELETE changes nothing.
 */
export async function removeTicker(ticker: string): Promise<ActionResult<null>> {
  const { watchlist, portfolio } = accountStore.getState();
  const order = watchlist.data?.map((e) => e.ticker) ?? [];
  const positions = portfolio.data?.positions.map((p) => p.ticker) ?? [];
  const next = selectionAfterRemoval(order, ticker, selectionStore.getState().selected, positions);
  try {
    await deleteWatchlist(ticker);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
  if (selectionStore.getState().selected === ticker) moveSelection(next);
  await refreshWatchlist();
  return { result: null, changedTickers: [ticker] };
}

/**
 * Restore the seeded account: the reset response replaces the portfolio (superseding any
 * refresh in flight), then watchlist and history are refetched. Live price series are kept.
 * The server also deleted the chat history, so the chat is cleared too, and a reply still in
 * flight is dropped by clearChat() (03-UI-SPEC "Reset interaction"). A failed reset clears nothing.
 */
export async function resetAccount(): Promise<ActionResult<Portfolio>> {
  const result = await postReset();
  clearChat();
  setPortfolio(result);
  await Promise.all([refreshWatchlist(), refreshHistory()]);
  return { result, changedTickers: [] };
}
