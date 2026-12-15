// Shapes from planning/PLAN.md §6 and §8.

export type Direction = "up" | "down" | "flat";

export interface PriceUpdate {
  ticker: string;
  price: number;
  previous_price: number;
  reference_price: number;
  direction: Direction;
  timestamp: string;
}

export interface Position {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number | null;
  market_value: number | null;
  unrealized_pnl: number | null;
  unrealized_pnl_percent: number | null;
}

export interface Portfolio {
  cash_balance: number;
  total_value: number | null;
  unrealized_pnl: number | null;
  positions: Position[];
}

export interface TradeResult {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  executed_at: string;
  cash_balance: number;
}

export interface Snapshot {
  total_value: number;
  recorded_at: string;
}

export interface WatchlistItem {
  ticker: string;
  price: number | null;
  previous_price: number | null;
  reference_price: number | null;
}

export type ActionStatus = "executed" | "failed";

export interface WatchlistAction {
  ticker: string;
  action: "add" | "remove";
  status: ActionStatus;
  error: string | null;
}

export interface TradeAction {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number | null;
  status: ActionStatus;
  error: string | null;
}

export interface ChatActions {
  watchlist_changes: WatchlistAction[];
  trades: TradeAction[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  actions: ChatActions | null;
  created_at: string;
}

export type ConnectionState = "connected" | "reconnecting" | "disconnected";
