---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
<!-- refreshed: 2026-12-14 -->
# Architecture

**Analysis Date:** 2026-12-14

## Implementation Status

Only the market data component and its supporting database and app wiring exist. The rest of the platform in `planning/PLAN.md` is specified but not yet built:

- **Built:** FastAPI app and lifespan (`backend/app/main.py`), SQLite schema and init (`backend/app/database/`), market data package (`backend/app/market/`), the SSE price stream, and the `GET /api/health` endpoint.
- **Not built (planned):** portfolio, trade, watchlist, and chat routes; portfolio snapshot recording and cleanup; LLM integration; the Next.js frontend (`frontend/` does not exist); `scripts/`; `Dockerfile`; `docker-compose.yml`; the Playwright suite in `test/`.
- **Present but unused by any route yet:** `sync_priced_tickers()` in `backend/app/services/pricing.py`, and the `get_price_cache()` / `get_market_source()` dependency helpers in `backend/app/main.py`. They are ready for the planned trade and watchlist routes.

## Pattern Overview

**Overall:** Single-process, layered FastAPI service with a background producer, an in-memory cache, and SSE fan-out. The data layer is built to be reused by future routes.

**Key Characteristics:**
- One process, one event loop. The price cache and market background task live in process memory, so uvicorn must run with a single worker (`backend/app/main.py` docstring; PLAN.md §6).
- Strategy pattern for market data: an abstract `MarketDataSource` (`backend/app/market/interface.py`) with two implementations, `SimulatorDataSource` (`backend/app/market/simulator.py`) and `MassiveDataSource` (`backend/app/market/massive_source.py`). The choice is made at startup by `create_market_data_source()` (`backend/app/market/factory.py`) from `MASSIVE_API_KEY`.
- Single writer, many readers: one producer task writes to `PriceCache` (`backend/app/market/cache.py`); SSE generators read snapshots from it.
- Version-driven push: the SSE generator compares the cache version and emits a full-state event only when the version changes, so each tick produces one event (`backend/app/market/stream.py`).
- Database access is plain `sqlite3` with no ORM. Each call opens a connection through the `connect()` context manager, which commits on success and rolls back on error (`backend/app/database/__init__.py`).
- Single user, hardcoded: every table has `user_id` defaulting to `"default"` (`backend/app/database/schema.sql`).

## Layers

**Application wiring (composition root):**
- Purpose: create the database, cache, and market source; hold them on `app.state`; start and stop the background task.
- Location: `backend/app/main.py`
- Contains: `lifespan` context manager, `app = FastAPI(...)`, router inclusion, `/api/health`, dependency helpers.
- Depends on: `app.database`, `app.market`, `app.market.stream`, `app.services.pricing`
- Used by: uvicorn (`app.main:app`) and the test client (`backend/tests/asgi.py`, `backend/tests/test_app.py`)

**HTTP / streaming routes:**
- Purpose: expose market data over HTTP.
- Location: `backend/app/market/stream.py` (the only router so far; mounted via `app.include_router`). Health is defined inline in `backend/app/main.py`.
- Contains: `GET /api/stream/prices` (`stream_prices`), SSE event formatting (`format_prices_event`), and the `price_events` async generator.
- Depends on: `PriceCache` and `PriceUpdate`.
- Used by: the browser `EventSource` once the frontend exists.

**Services (cross-cutting domain glue):**
- Purpose: compute the set of tickers that must be priced from database state.
- Location: `backend/app/services/pricing.py`
- Contains: `priced_tickers()` (watchlist union open positions) and `sync_priced_tickers(source)`.
- Depends on: `app.database` (`get_watchlist_tickers`, `get_position_tickers`) and `app.market.MarketDataSource`.
- Used by: `backend/app/main.py` at startup. `sync_priced_tickers` is intended for watchlist removal, sells that close a position, and reset.

**Market data (producers and cache):**
- Purpose: produce prices for a ticker set and store the latest value per ticker.
- Location: `backend/app/market/`
- Contains:
  - `interface.py`: `MarketDataSource` ABC (`start`, `stop`, `add_ticker`, `remove_ticker`, `get_tickers`, `set_tickers`).
  - `simulator.py`: `GBMSimulator` (pure, synchronous GBM with correlated moves and random events) wrapped by `SimulatorDataSource` (asyncio task, ~500 ms ticks).
  - `massive_source.py`: `MassiveDataSource` REST poller with snapshot and end-of-day modes, retry and backoff, and parsing helpers (`parse_snapshot`, `parse_grouped_daily`, `pick_price`).
  - `seeds.py`: seed prices, per-ticker GBM parameters, and sector correlation (`params_for`, `SECTORS`).
  - `tickers.py`: `normalize_ticker` and `InvalidTickerError`.
  - `cache.py`: `PriceCache` with a lock, a monotonically increasing version, and `update` / `get` / `snapshot` / `remove`.
  - `models.py`: `PriceUpdate` frozen dataclass with `direction`, `change_percent`, and `to_dict()` (SSE wire format).
  - `factory.py`: `create_market_data_source(cache)`.
  - `demo.py` and `__main__.py`: developer tools (a terminal dashboard via `market-demo`, and `python -m app.market`).
- Depends on: `httpx` (Massive only), `asyncio`, `random`, `math`.
- Used by: `app.main` (lifespan) and `app.market.stream`.

**Persistence:**
- Purpose: schema creation, seeding, and small read helpers.
- Location: `backend/app/database/` (`__init__.py`, `schema.sql`)
- Contains: `init_db()` (idempotent `executescript` of `schema.sql`, plus seeding on first run), `connect()`, `utc_now_iso()`, `get_watchlist_tickers()`, `get_position_tickers()`, and the constants `DEFAULT_USER`, `DEFAULT_CASH`, `DEFAULT_WATCHLIST`.
- Depends on: stdlib `sqlite3`.
- Used by: `app.main` (startup) and `app.services.pricing`.

## Data Flow

### Startup

1. uvicorn imports `app.main:app`. The `lifespan` context begins (`backend/app/main.py`).
2. `init_db()` creates `db/finally.db` (or `/app/db/finally.db` in Docker) if needed, enables WAL, runs `schema.sql`, and seeds the default profile and watchlist on first run (`backend/app/database/__init__.py`).
3. `PriceCache()` is created, then `create_market_data_source(cache)` selects Massive or the simulator from the environment (`backend/app/market/factory.py`).
4. `source.start(priced_tickers())` starts the background task with the watchlist plus open positions (`backend/app/services/pricing.py`).
5. `app.state.price_cache` and `app.state.market_source` are set. The app begins serving requests.

### Price Tick to Browser (Primary Path)

1. The simulator's `_run` loop (or the Massive `_run` poller) advances prices and calls `_write(ticker, price)` on the cache (`backend/app/market/simulator.py` around line 95-105; `backend/app/market/massive_source.py`).
2. `PriceCache.update()` stores a new `PriceUpdate`, sets `previous_price` from the replaced entry, and increments `_version` under lock (`backend/app/market/cache.py`).
3. Each open SSE connection's `price_events` generator polls `cache.snapshot()` every 50 ms. When the version changed, it yields `format_prices_event(prices)` (`backend/app/market/stream.py`).
4. If nothing has changed for 15 s, it yields a `: keep-alive` comment instead.
5. The client receives `data: {"prices": [...]}`, with rows sorted by ticker and fields `ticker`, `price`, `previous_price`, `reference_price`, `direction`, `timestamp`, all rounded per `PriceUpdate.to_dict()`.

### Ticker Set Changes (Planned Routes)

1. A route modifies the watchlist or positions in the database inside one transaction, using `connect()`.
2. After the commit, the route calls `sync_priced_tickers(source)` (for removals and closed positions) or `source.add_ticker(t)` (for watchlist adds).
3. `MarketDataSource.set_tickers()` diffs the current set against the desired set and calls `remove_ticker` / `add_ticker` for the difference (`backend/app/market/interface.py`).
4. Simulator adds return a seed price immediately. Massive adds have price `None` until the next successful poll.

**State Management:**
- Durable state (cash, positions, watchlist, trades, snapshots, chat) lives in SQLite.
- Live prices and their previous values live only in `PriceCache`. Simulator prices restart from seeds on process restart. Position data persists, so unrealized P&L can jump after a restart (PLAN.md §6).
- Simulator state (`GBMSimulator._prices`, `_reference`, `_last_seen`) is kept in memory in `backend/app/market/simulator.py`.

## Key Abstractions

**`MarketDataSource` (ABC):**
- Purpose: one contract for all price sources, so downstream code does not depend on where prices come from.
- Examples: `backend/app/market/interface.py`, `backend/app/market/simulator.py` (`SimulatorDataSource`), `backend/app/market/massive_source.py` (`MassiveDataSource`)
- Pattern: template-style base class. Subclasses implement `start`, `stop`, `add_ticker`, `remove_ticker`, `get_tickers`. `set_tickers` is shared. `is_running` is shared, based on `self._task`.

**`PriceCache`:**
- Purpose: thread-safe latest-price store and change counter.
- Examples: `backend/app/market/cache.py`
- Pattern: a `threading.Lock` around a dict and a version integer. Readers use `snapshot()` (version and copy together). Note that the lock is a `threading.Lock`, although the code runs on one asyncio loop; the lock is held only briefly.

**`PriceUpdate`:**
- Purpose: immutable price record, and the single place the SSE wire format is defined.
- Examples: `backend/app/market/models.py`
- Pattern: frozen, slotted dataclass. `direction` compares unrounded prices. `change_percent` implements `(price - reference) / reference * 100`.

**`GBMSimulator` (pure core):**
- Purpose: deterministic-friendly price math with no I/O and no clock, separated from the async wrapper.
- Examples: `backend/app/market/simulator.py`, with seeds in `backend/app/market/seeds.py`
- Pattern: functional core and imperative shell. `SimulatorDataSource` owns the asyncio task and calls `GBMSimulator.step()` on an interval. `DEMO_TIME_SCALE = 10.0` speeds up market time for visible sparkline movement.

**`connect()` transaction helper:**
- Purpose: consistent commit and rollback for SQLite.
- Examples: `backend/app/database/__init__.py`
- Pattern: `closing(sqlite3.connect(...))` wrapped in `with conn:`. Callers use it as a context manager; `sqlite3.Row` is the row factory.

## Entry Points

**ASGI application:**
- Location: `backend/app/main.py` (`app`)
- Triggers: `uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1` (documented in the module docstring)
- Responsibilities: lifespan startup and shutdown, route registration, and `/api/health`.

**Market demo CLI:**
- Location: `backend/app/market/demo.py` (`main`), exposed as the `market-demo` script in `backend/pyproject.toml`
- Triggers: `uv run market-demo`
- Responsibilities: a live terminal view of the price source with sparklines and event detection. It builds its own `PriceCache` and source via `make_source`.

**Market smoke CLI:**
- Location: `backend/app/market/__main__.py`
- Triggers: `uv run python -m app.market [seconds]`
- Responsibilities: prints prices for five fixed tickers from the active source.

**Test entry:**
- Location: `backend/tests/conftest.py`, `backend/tests/asgi.py`
- Triggers: `pytest` from `backend/` (`asyncio_mode = "auto"` in `backend/pyproject.toml`)

## Architectural Constraints

- **Threading:** a single asyncio event loop. The market source runs as an `asyncio.Task` (`asyncio.create_task` in `SimulatorDataSource.start` and `MassiveDataSource.start`). Blocking `sqlite3` calls run on the loop thread. Massive uses `httpx.AsyncClient`.
- **Worker count:** must be 1. The cache and background task are per process, so multiple workers would create multiple independent price feeds and caches.
- **Global state:** `DB_PATH` is a module-level constant in `backend/app/database/__init__.py` (tests monkeypatch it in `backend/tests/conftest.py`). Factory and source choice read `MASSIVE_API_KEY` from `os.environ` at startup. `app` is a module-level singleton in `backend/app/main.py`.
- **Circular imports:** none detected. Dependency direction is `main` → `services` / `market` / `database`; `market` does not import `database` or `services`; `database` imports nothing from the app.
- **Database path:** `_default_db_path()` checks `backend/db/`, then falls back to the repo-level `db/`. `backend/app/database/` is deliberately not named `db/` (PLAN.md §4), to avoid clashing with the Docker volume at `/app/db`.
- **Transactions:** the `connect()` helper gives one transaction per `with` block. Planned trade logic must keep cash check, cash update, position update, and trade insert in one block (PLAN.md §8).

## Anti-Patterns

### Unused dependency helpers in the composition root

**What happens:** `get_price_cache` and `get_market_source` in `backend/app/main.py` are defined but not used by any route. `sync_priced_tickers` in `backend/app/services/pricing.py` is also unused.
**Why it's wrong:** These are untested in production paths and may drift from the real wiring.
**Do this instead:** Use them through `Depends(get_price_cache)` and `Depends(get_market_source)` in each new route module, and call `sync_priced_tickers` after each commit that changes the watchlist or positions.

### Route modules placed next to streaming code

**What happens:** `backend/app/market/stream.py` defines a router inside the market package, and it is the only router besides the inline health endpoint.
**Why it's wrong:** Planned portfolio, watchlist, and chat routes will not belong in the market package. Mixing them into `market/` would blur the boundary between data producers and API surface.
**Do this instead:** Put new HTTP routers in a dedicated package, such as `backend/app/api/` (not yet created), and register each with `app.include_router` in `backend/app/main.py`, as `stream_router` is registered now.

### Direct database calls without a service layer

**What happens:** `get_watchlist_tickers` and `get_position_tickers` in `backend/app/database/__init__.py` are the only query helpers. Each opens its own connection.
**Why it's wrong:** Trade and watchlist logic will need to run several statements in one transaction. Opening a separate connection per helper breaks atomicity.
**Do this instead:** For multi-statement writes, use one `with connect() as conn:` block and pass `conn` through the helpers, or add helpers that accept an open connection.

## Error Handling

**Strategy:** Errors are handled at the producer and at the transaction boundary. The SSE path has no error responses.

**Patterns:**
- Market sources catch and log poll failures. Massive backs off using status-based delays (`_delay_after_status`, `_base_retry` in `backend/app/market/massive_source.py`).
- `connect()` rolls back the transaction on exception and re-raises.
- `InvalidTickerError` (`backend/app/market/tickers.py`) signals malformed tickers. The planned API layer must map it to 422 (PLAN.md §8).
- `stop()` is idempotent on both sources (interface contract, `backend/app/market/interface.py`).
- The planned global error format (`{"detail": "..."}`, with the FastAPI validation handler overridden) is not yet implemented.

## Cross-Cutting Concerns

**Logging:** standard library `logging`, one module logger per file (`log = logging.getLogger(__name__)`). `__main__.py` and `demo.py` configure output. The server does not configure logging explicitly.
**Validation:** ticker normalization and format checks in `backend/app/market/tickers.py`. No request-body models exist yet.
**Authentication:** none, by design (single-user, no login, PLAN.md §2 and §11). The port must be bound to `127.0.0.1` in Docker.
**Time:** UTC everywhere. `utc_now_iso()` in `backend/app/database/__init__.py` and `format_timestamp()` in `backend/app/market/models.py` produce ISO 8601 with a `Z` suffix.

---

*Architecture analysis: 2026-12-14*
