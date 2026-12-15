// frontend/lib/account/actions.ts
// Skeleton for the RED step: contract names with no behavior yet.
import type { Portfolio, TradeRequest, TradeResult, WatchlistEntry } from "@/lib/api/types";

export type ActionResult<T> = { result: T; changedTickers: string[] };

const notImplemented = (): Promise<never> => Promise.reject(new Error("not implemented"));

export async function trade(req: TradeRequest): Promise<ActionResult<TradeResult>> {
  void req;
  return notImplemented();
}

export async function addTicker(raw: string): Promise<ActionResult<WatchlistEntry>> {
  void raw;
  return notImplemented();
}

export async function removeTicker(ticker: string): Promise<ActionResult<null>> {
  void ticker;
  return notImplemented();
}

export async function resetAccount(): Promise<ActionResult<Portfolio>> {
  return notImplemented();
}
