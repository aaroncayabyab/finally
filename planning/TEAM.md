# Agent Team: Ownership and Contracts

The shared contract for the agent team building the rest of FinAlly. PLAN.md is the spec; this file says **who owns which files** and **the Python interfaces between owners**, so agents can work in parallel. `MARKET_DATA_SUMMARY.md` §10 explains how to use the existing price cache and data source.

If you need to change an interface below, message its owner (and the lead) first, then update this file.

## Team and file ownership

Only edit files you own. Need a change in someone else's file? Send them a message.

| Agent (name) | Owns |
|---|---|
| `database` | `backend/app/database/**`, `backend/tests/database/**` (move/extend `tests/test_database.py`) |
| `backend` | `backend/app/main.py`, `backend/app/api/**`, `backend/app/services/**`, `backend/tests/api/**`, `backend/tests/services/**`, `backend/tests/test_app.py` |
| `llm` | `backend/app/llm/**`, `backend/tests/llm/**`; the only agent that edits `backend/pyproject.toml` / `uv.lock` (others ask `llm` to add a dependency) |
| `frontend` | `frontend/**` |
| `devops` | `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `scripts/**`, `.env.example`, `.gitignore` |
| `tester` | `test/**` (Playwright E2E) |

`backend/app/market/**` is finished. Do not change it without telling the lead.

Nobody commits or pushes; the lead does.

## Backend interfaces

### `database` → provides (in `app/database/`, all take optional `db_path` like the existing helpers, all default `user_id="default"`)

Repository functions; plain SQL, no knowledge of prices or the cache:

- `get_cash(conn_or_path...) -> float`, `get_positions(...) -> list[dict(ticker, quantity, avg_cost)]`
- `apply_trade(ticker, side, quantity, price, ...) -> dict(ticker, side, quantity, price, executed_at, cash_balance)` — **one transaction**: checks cash/shares, updates cash, upserts/deletes position (weighted avg cost on buys, unchanged on sells, delete at ~0 with tolerance e.g. 1e-9), inserts trade. Raises `InsufficientCash` / `InsufficientShares` (subclasses of `TradeRejected(Exception)` with a human message) — define these in `app/database/`.
- `add_watchlist(ticker) -> bool` (False if already present), `remove_watchlist(ticker) -> bool` (False if absent), existing `get_watchlist_tickers`.
- `record_snapshot(total_value, recorded_at=None)`, `get_history(max_points=500) -> list[dict(total_value, recorded_at)]` (time-spaced selection per PLAN §8, always first + latest), `cleanup_snapshots(now=None) -> int` (PLAN §7 tiers, UTC-aligned slots, keep last in slot, always first + latest, idempotent, one transaction).
- `add_chat_message(role, content, actions: dict | None) -> dict(role, content, actions, created_at)`, `get_chat_messages(limit=None) -> list[dict]` oldest first (limit = last N).
- `reset_user(initial_snapshot_value=10000.0)` — one transaction: clear positions, trades, snapshots, chat; cash = 10000; watchlist = default 10; record one snapshot.

### `backend` → provides (in `app/services/`)

- `app/services/portfolio.py`: `portfolio_view(cache) -> dict` in the `GET /api/portfolio` shape; `total_value(cache) -> float` (positions with no price valued at avg_cost, per MARKET_DATA_SUMMARY §10).
- `app/services/trading.py`: `async execute_trade(ticker, side, quantity, cache, source) -> dict` (POST /trade response shape). Validates/normalizes ticker, side, quantity (>0, ≤4 dp); raises `TradeValidationError` (→422) or `TradeRejected` (→400, incl. "No price available for X"). Records a snapshot after the trade and syncs priced tickers when a position closes.
- `app/services/watchlist.py`: `async add_to_watchlist(ticker, cache, source) -> dict` (watchlist item shape), `async remove_from_watchlist(ticker, source) -> None` (raises `NotOnWatchlist` → 404), both syncing the market source as §10 says.
- All routes under `/api/*`, error format `{"detail": "string"}` everywhere (incl. validation override), static frontend served from `backend/static/` (when present) with SPA-style fallback to `index.html`, background tasks: snapshot every 60 s, `cleanup_snapshots` at startup + hourly.
- Mounts `app.llm` router: `from app.llm.router import router as chat_router`.

### `llm` → provides (in `app/llm/`)

- `app/llm/router.py`: `router = APIRouter()` with `GET /api/chat` and `POST /api/chat` (PLAN §8/§9 shapes and error codes 502/503/504). Gets cache/source via `app.main.get_price_cache` / `get_market_source` dependencies (or `request.app.state`).
- Uses `backend`'s `execute_trade`, `add_to_watchlist`, `remove_from_watchlist` and `portfolio_view`; `database`'s chat functions. Watchlist changes first, then trades, each with its own result.
- LiteLLM ≥ 1.101.0, model `openai/gpt-6-luna`, `reasoning_effort="low"`, 30 s timeout, structured outputs. `LLM_MOCK=true` table from PLAN §9.

## Frontend ↔ backend

The REST/SSE contract is PLAN.md §6 and §8, exactly. The frontend builds a static export into `frontend/out/`; the Dockerfile copies it to `/app/static` (`backend/static/` when run locally).

For E2E stability, `frontend` adds `data-testid` attributes to key elements and lists them in `frontend/TESTIDS.md` for `tester`.

## Workflow

1. Build your part with unit tests (`cd backend && uv run pytest`, `cd frontend && npm test`).
2. When your part works, message the lead and the agents that depend on you.
3. `tester` runs Playwright against the container (or against `uvicorn` serving `backend/static/` if Docker is unavailable) and sends each failure to the owning agent by name, copying the lead.
4. Owners fix and reply to `tester`, who re-runs.
