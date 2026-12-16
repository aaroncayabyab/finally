// frontend/lib/api/types.ts
// Wire shapes of the backend API, as built (PLAN.md §6, §8). Prices are cent-rounded and
// timestamps are ISO 8601 UTC strings.

/** backend/app/market/models.py `Direction`. */
export type Direction = "up" | "down" | "flat";

/** One SSE row: backend/app/market/models.py `PriceUpdate.to_dict`. */
export type PriceRow = {
  ticker: string;
  price: number;
  previous_price: number;
  reference_price: number;
  direction: Direction;
  timestamp: string;
};

/** One position: backend/app/services/valuation.py `_value_position`. Null when unpriced. */
export type Position = {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number | null;
  market_value: number | null;
  unrealized_pnl: number | null;
  unrealized_pnl_percent: number | null;
};

/** GET /api/portfolio: backend/app/services/valuation.py `PortfolioView.to_dict`. */
export type Portfolio = {
  cash_balance: number;
  total_value: number | null;
  unrealized_pnl: number | null;
  positions: Position[];
};

export type Side = "buy" | "sell";

/** POST /api/portfolio/trade body. `quantity` must be a JSON number (strict on the server). */
export type TradeRequest = { ticker: string; side: Side; quantity: number };

/** POST /api/portfolio/trade response: backend/app/services/trading.py. */
export type TradeResult = {
  ticker: string;
  side: Side;
  quantity: number;
  price: number;
  executed_at: string;
  cash_balance: number;
};

/** One watchlist item: backend/app/services/portfolio.py `Portfolio._entry`. */
export type WatchlistEntry = {
  ticker: string;
  price: number | null;
  previous_price: number | null;
  reference_price: number | null;
};

/** One history point: backend/app/services/portfolio.py (GET /api/portfolio/history). */
export type Snapshot = { total_value: number; recorded_at: string };

// --- chat (PLAN.md §8 POST/GET /api/chat; backend/app/services/portfolio.py action results) ---

/** Every action result is either applied or rejected with a reason. */
export type ActionStatus = "executed" | "failed";

/** One trade the assistant submitted. `price` is the fill, or null when it failed. */
export type TradeAction = {
  ticker: string;
  side: Side;
  quantity: number | null;
  price: number | null;
  status: ActionStatus;
  error: string | null;
};

/** One watchlist change the assistant submitted. */
export type WatchlistAction = {
  ticker: string;
  action: "add" | "remove";
  status: ActionStatus;
  error: string | null;
};

/** Watchlist changes run before trades (PLAN.md §9), and both lists keep that order. */
export type ChatActions = { watchlist_changes: WatchlistAction[]; trades: TradeAction[] };

/** One stored chat row. User rows have `actions: null`; assistant rows always carry an object. */
export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  actions: ChatActions | null;
  created_at: string;
};
