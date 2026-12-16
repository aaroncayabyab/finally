// frontend/lib/api/endpoints.ts
// One function per REST route (PLAN.md §8; backend/app/api/portfolio.py, watchlist.py, chat.py).
import { ApiError, apiFetch, NETWORK_ERROR } from "./client";
import type {
  ChatMessage,
  Portfolio,
  Snapshot,
  TradeRequest,
  TradeResult,
  WatchlistEntry,
} from "./types";

const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

/** A 2xx that should carry a body but did not is treated like an unreadable response. */
function required<T>(value: T | null): T {
  if (value === null) throw new ApiError(0, NETWORK_ERROR);
  return value;
}

export async function getPortfolio(): Promise<Portfolio> {
  return required(await apiFetch<Portfolio>("/api/portfolio"));
}

export async function getHistory(): Promise<Snapshot[]> {
  return required(await apiFetch<{ snapshots: Snapshot[] }>("/api/portfolio/history")).snapshots;
}

export async function getWatchlist(): Promise<WatchlistEntry[]> {
  return required(await apiFetch<{ tickers: WatchlistEntry[] }>("/api/watchlist")).tickers;
}

/** `quantity` goes out as a JSON number: the server's strict mode rejects strings with 422. */
export async function postTrade(req: TradeRequest): Promise<TradeResult> {
  const body: TradeRequest = { ticker: req.ticker, side: req.side, quantity: req.quantity };
  return required(await apiFetch<TradeResult>("/api/portfolio/trade", json(body)));
}

/** Adding a ticker that is already watched is a 200 no-op that returns the same entry. */
export async function postWatchlist(ticker: string): Promise<WatchlistEntry> {
  return required(await apiFetch<WatchlistEntry>("/api/watchlist", json({ ticker })));
}

/** 204 with no body; a ticker that is not watched is a 404 ApiError. */
export async function deleteWatchlist(ticker: string): Promise<void> {
  await apiFetch<null>(`/api/watchlist/${encodeURIComponent(ticker)}`, { method: "DELETE" });
}

export async function postReset(): Promise<Portfolio> {
  return required(await apiFetch<Portfolio>("/api/portfolio/reset", { method: "POST" }));
}

/** The stored conversation, oldest first (PLAN.md §8 GET /api/chat). */
export async function getChat(): Promise<ChatMessage[]> {
  return required(await apiFetch<{ messages: ChatMessage[] }>("/api/chat")).messages;
}

/**
 * Send one chat message and return the assistant's reply with its action results.
 * Errors arrive as ApiError: 503 without a key, 502/504 for a failed or slow model, 409 busy.
 */
export async function postChat(message: string, signal?: AbortSignal): Promise<ChatMessage> {
  return required(await apiFetch<ChatMessage>("/api/chat", { ...json({ message }), signal }));
}
