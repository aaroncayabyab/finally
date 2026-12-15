// frontend/lib/account/accountStore.ts
// Server state from GET /api/portfolio, /api/watchlist and /api/portfolio/history
// (backend/app/api/portfolio.py, watchlist.py), held outside React with explicit refreshes.
// A failed refresh keeps the data already shown and records the server's message. When requests
// for one resource overlap, only the most recently started one may write (edge UI-07, PFUI-02).
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { ApiError, NETWORK_ERROR } from "@/lib/api/client";
import { getHistory, getPortfolio, getWatchlist } from "@/lib/api/endpoints";
import type { Portfolio, Snapshot, WatchlistEntry } from "@/lib/api/types";

export type ResourceStatus = "idle" | "loading" | "ready" | "error";

export type Resource<T> = { data: T | null; status: ResourceStatus; error: string | null };

export type AccountState = {
  portfolio: Resource<Portfolio>;
  watchlist: Resource<WatchlistEntry[]>;
  history: Resource<Snapshot[]>;
};

type Key = keyof AccountState;

const idle = <T>(): Resource<T> => ({ data: null, status: "idle", error: null });

export const accountStore = createStore<AccountState>()(() => ({
  portfolio: idle<Portfolio>(),
  watchlist: idle<WatchlistEntry[]>(),
  history: idle<Snapshot[]>(),
}));

/** Monotonic request numbers; never reset, so a request from before a test reset stays stale. */
let nextSeq = 0;
/** The number of the most recently started write, per resource (0: none since reset). */
const seq: Record<Key, number> = { portfolio: 0, watchlist: 0, history: 0 };

/** Claim the right to write `key`: every earlier request for it becomes stale. */
function begin(key: Key): number {
  nextSeq += 1;
  seq[key] = nextSeq;
  return nextSeq;
}

const isLatest = (key: Key, n: number): boolean => seq[key] === n;

function patch<K extends Key>(key: K, next: Partial<AccountState[K]>): void {
  accountStore.setState((s) => ({ [key]: { ...s[key], ...next } }) as Pick<AccountState, K>);
}

async function refresh<K extends Key>(
  key: K,
  load: () => Promise<NonNullable<AccountState[K]["data"]>>,
): Promise<void> {
  const n = begin(key);
  if (accountStore.getState()[key].data === null) {
    patch(key, { status: "loading" } as Partial<AccountState[K]>);
  }
  try {
    const data = await load();
    if (!isLatest(key, n)) return; // a newer refresh or setPortfolio owns this resource
    patch(key, { data, status: "ready", error: null } as Partial<AccountState[K]>);
  } catch (err) {
    if (!isLatest(key, n)) return;
    const message = err instanceof ApiError ? err.detail : NETWORK_ERROR;
    const hasData = accountStore.getState()[key].data !== null;
    patch(key, {
      status: hasData ? "ready" : "error",
      error: message,
    } as Partial<AccountState[K]>);
  }
}

export function refreshPortfolio(): Promise<void> {
  return refresh("portfolio", getPortfolio);
}

export function refreshWatchlist(): Promise<void> {
  return refresh("watchlist", getWatchlist);
}

export function refreshHistory(): Promise<void> {
  return refresh("history", getHistory);
}

/** Load all three resources in parallel. Never throws. */
export async function loadAll(): Promise<void> {
  await Promise.all([refreshPortfolio(), refreshWatchlist(), refreshHistory()]);
}

/**
 * Replace the portfolio with a response that already carries it (POST /api/portfolio/reset).
 * Any refresh started before this call is discarded when it lands.
 */
export function setPortfolio(p: Portfolio): void {
  begin("portfolio");
  patch("portfolio", { data: p, status: "ready", error: null });
}

export function usePortfolioResource(): Resource<Portfolio> {
  return useStore(accountStore, (s) => s.portfolio);
}

export function useWatchlistResource(): Resource<WatchlistEntry[]> {
  return useStore(accountStore, (s) => s.watchlist);
}

export function useHistoryResource(): Resource<Snapshot[]> {
  return useStore(accountStore, (s) => s.history);
}

/** Idle resources and no current request, so in-flight responses from a prior test are dropped. */
export function _resetAccountForTests(): void {
  seq.portfolio = seq.watchlist = seq.history = 0;
  accountStore.setState(accountStore.getInitialState(), true);
}
