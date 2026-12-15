import type {
  ChatMessage,
  Portfolio,
  Snapshot,
  TradeResult,
  WatchlistItem,
} from "./types";

/** An error response from the backend. `detail` is the human-readable message. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(detail);
    this.name = "ApiError";
  }
}

function detailFrom(body: unknown, status: number): string {
  if (body && typeof body === "object" && "detail" in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d.length > 0) {
      const first = d[0] as { msg?: string };
      if (first && typeof first.msg === "string") return first.msg;
    }
  }
  return `Request failed (${status})`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check that FinAlly is running.");
  }
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw new ApiError(res.status, detailFrom(body, res.status));
  return body as T;
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  getPortfolio: () => request<Portfolio>("/api/portfolio"),
  trade: (ticker: string, quantity: number, side: "buy" | "sell") =>
    request<TradeResult>("/api/portfolio/trade", post({ ticker, quantity, side })),
  getHistory: () => request<{ snapshots: Snapshot[] }>("/api/portfolio/history"),
  reset: () => request<Portfolio>("/api/portfolio/reset", { method: "POST" }),
  getWatchlist: () => request<{ tickers: WatchlistItem[] }>("/api/watchlist"),
  addTicker: (ticker: string) => request<WatchlistItem>("/api/watchlist", post({ ticker })),
  removeTicker: (ticker: string) =>
    request<void>(`/api/watchlist/${encodeURIComponent(ticker)}`, { method: "DELETE" }),
  getChat: () => request<{ messages: ChatMessage[] }>("/api/chat"),
  sendChat: (message: string) => request<ChatMessage>("/api/chat", post({ message })),
};
