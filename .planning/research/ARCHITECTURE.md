# Architecture Research

**Domain:** Single-user, single-process AI trading workstation (FastAPI + SQLite + SSE backend, static Next.js SPA frontend, LLM agent that executes trades)
**Researched:** 2026-12-14
**Confidence:** HIGH for backend wiring (based on the existing code and a local sqlite3 check); MEDIUM for library-specific APIs (Context7 and official docs, tiered MEDIUM by the classify-confidence seam)

This document covers how the parts of PLAN.md that are not built yet plug into the market-data core that already exists (`PriceCache`, `MarketDataSource`, the SSE stream, `connect()`, `sync_priced_tickers()`). It makes a definite call on each structural question and ends with a build order driven by dependencies.

---

## Standard Architecture

### System Overview

```
┌──────────────────────────────── Browser (static Next.js export) ────────────────────────────────┐
│                                                                                                  │
│  ┌──────────── Feature components (read-only views + intents) ────────────┐   ┌──────────────┐   │
│  │ Header  Watchlist  MainChart  Heatmap  PnlChart  Positions  TradeBar   │   │  ChatPanel   │   │
│  └───────┬──────────────┬───────────────────────┬──────────────┬─────────┘   └──────┬───────┘   │
│          │ narrow       │ ring-buffer reads     │ derived      │ mutations          │           │
│          │ selectors    │ (non-reactive)        │ portfolio    │                    │           │
│  ┌───────▼──────────────▼───────┐   ┌───────────▼──────────────▼────────────────────▼────────┐   │
│  │ marketStore (Zustand vanilla)│   │ Server-state cache (TanStack Query)                    │   │
│  │  prices{} · status · buffers │   │  ['portfolio'] ['watchlist'] ['history'] ['chat']       │   │
│  └───────▲──────────────────────┘   └───────────▲────────────────────────────────────────────┘   │
│          │ one set() per SSE event              │ fetch / invalidate                             │
│  ┌───────┴──────────────┐            ┌──────────┴──────────┐                                     │
│  │ priceStream (singleton│            │ api client (fetch)  │  same origin, {"detail"} → ApiError │
│  │ EventSource + status) │            │                     │                                     │
│  └───────▲──────────────┘            └──────────▲──────────┘                                     │
└──────────┼──────────────────────────────────────┼────────────────────────────────────────────────┘
           │ GET /api/stream/prices (SSE)         │ /api/* (JSON)
┌──────────┼──────────────────────────────────────┼──── FastAPI process (1 uvicorn worker) ─────────┐
│  ┌───────┴──────────┐   ┌───────────────────────┴───────────────────────────────┐  ┌───────────┐  │
│  │ market/stream.py │   │ api/  portfolio.py  watchlist.py  chat.py  system.py   │  │ frontend  │  │
│  │ (exists)         │   │       errors.py (one {"detail"} format)  deps.py       │  │ mount "/" │  │
│  └───────▲──────────┘   └───────┬───────────────────────────┬───────────────────┘  └───────────┘  │
│          │                      │                           │                                     │
│          │              ┌───────▼───────────────┐   ┌───────▼────────────┐                        │
│          │              │ services/portfolio.py │◄──│ services/chat.py   │──► llm/ (LLMClient:    │
│          │              │ Portfolio (app svc):  │   │ context, history,  │     LiteLLM | Mock |   │
│          │              │  asyncio.Lock, trade, │   │ execute actions,   │     Unavailable)       │
│          │              │  watchlist, reset,    │   │ persist            │                        │
│          │              │  snapshot             │   └────────────────────┘                        │
│          │              └───┬──────────┬────────┘                                                 │
│          │   reads prices   │          │ pure domain fns (sync, take conn)                        │
│  ┌───────┴──────────┐◄──────┘   ┌──────▼──────────────────────────┐   ┌─────────────────────────┐  │
│  │ PriceCache       │           │ database/  transaction(immediate)│   │ tasks/ (lifespan-owned) │  │
│  │ (exists)         │           │            queries.py (conn-arg) │◄──│ snapshot recorder 60 s  │  │
│  └───────▲──────────┘           └──────────────┬──────────────────┘   │ snapshot cleanup 1 h    │  │
│  ┌───────┴──────────┐  set_tickers()           │                      └─────────────────────────┘  │
│  │ MarketDataSource │◄──── services/pricing.sync_priced_tickers (after commit)                     │
│  │ (exists)         │                          ▼                                                   │
│  └──────────────────┘                   SQLite finally.db (WAL)                                    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Direction of dependencies (backend):** `main` → `api` → `services` → (`database`, `market`, `llm`). `market`, `database` and `llm` never import `services` or `api`. `api/deps.py` reads singletons from `request.app.state`, so routers never import `main` (that would create an import cycle, because `main` imports the routers).

### Component Responsibilities

| Component | Owns | Implementation |
|-----------|------|----------------|
| `main.py` (composition root) | Building singletons, lifespan order, router and frontend registration | `create_app()` factory plus module-level `app = create_app()` for uvicorn |
| `config.py` | Reading env once: `OPENAI_API_KEY`, `LLM_MOCK`, `MASSIVE_API_KEY`, DB path, static dir | Frozen dataclass `Settings.from_env()`. No pydantic-settings needed |
| `api/*` routers | HTTP shape only: parse, validate, call the service, shape the response | `APIRouter` per area. Pydantic request/response models in `api/schemas.py` |
| `api/errors.py` | The single `{"detail": str}` error format and status mapping | `install_error_handlers(app)` registers handlers for domain errors, `RequestValidationError`, `HTTPException` and catch-all 500 |
| `api/deps.py` | Dependency providers: cache, source, portfolio service, LLM client | `def get_portfolio(request) -> Portfolio: return request.app.state.portfolio` and so on. Moved out of `main.py` |
| `services/portfolio.py` (`Portfolio`) | **The only write path** for cash, positions, trades, watchlist, reset and snapshots. Serializes mutations | Class built in lifespan with `(cache, source, lock)`. Async methods wrap sync domain functions |
| `services/trading.py` | Pure trade math and rules (weighted avg cost, epsilon close, cash and share checks) | Sync functions taking an open `conn` and a price. No cache, no asyncio |
| `services/valuation.py` | Portfolio valuation from DB rows plus cache prices (null-propagating) | Pure functions, shared by `GET /api/portfolio`, snapshots and chat context |
| `services/snapshots.py` | Recording, the cleanup keep-policy, history downsampling | Pure `keep_ids(rows, now)` and `downsample_by_time(rows, 500)`, plus thin DB wrappers |
| `services/chat.py` | Chat orchestration: context, last 20 messages, LLM call, execute actions through `Portfolio`, persist | Async function or class. Never touches trade SQL directly |
| `services/pricing.py` (exists) | Priced set = watchlist ∪ positions | Called by `Portfolio` after each commit that can shrink or grow the set |
| `llm/` | Model I/O only: prompt building, structured schema, client implementations | `LLMClient` Protocol with `LiteLLMClient`, `MockLLMClient` and `UnavailableLLMClient`. `create_llm_client(settings)` |
| `tasks/periodic.py` | Background loops owned by the lifespan | `run_periodic(fn, interval, run_immediately)` coroutine. Tasks cancelled on shutdown |
| `database/` | Connection and transaction helpers, schema, seed, SQL helpers taking `conn` | Adds `transaction(immediate=True)` and `queries.py`. Keeps `connect()` for reads |
| `market/` (exists) | Prices, cache, SSE | Left alone apart from the CONCERNS fixes (version-first SSE check, serialize once per version, 403 handling, `demo.py`/`rich` isolation) |
| Frontend `priceStream` | EventSource lifecycle, connection status, ring-buffer appends | Module singleton with ref-counted `connect()`/`release()`. Started in `useEffect`, never at import |
| Frontend `marketStore` | Latest price row per ticker, status, tick counter | Zustand vanilla store. Rows keep the same object identity when unchanged |
| Frontend server-state | Portfolio, watchlist, history, chat | TanStack Query: queries plus mutations that invalidate the affected keys |

---

## Recommended Project Structure

### Backend (additions are marked NEW; `market/` stays put)

```
backend/app/
├── main.py                  # create_app(): lifespan, include routers, install handlers, mount frontend
├── config.py                # NEW Settings.from_env() (db path, static dir, llm mode, keys)
├── errors.py                # NEW domain exceptions: TradeRejected, NotOnWatchlist, LLMUnavailable,
│                            #     LLMFailed, LLMTimeout (InvalidTickerError stays in market/tickers.py)
├── api/                     # NEW HTTP layer only
│   ├── __init__.py          #     api_router = include portfolio, watchlist, chat, system
│   ├── deps.py              #     get_price_cache, get_market_source, get_portfolio, get_llm (from app.state)
│   ├── errors.py            #     install_error_handlers(app) → {"detail": str} + status codes
│   ├── schemas.py           #     TradeRequest, WatchlistAdd, ChatRequest, response models
│   ├── portfolio.py         #     GET /api/portfolio, POST /trade, GET /history, POST /reset
│   ├── watchlist.py         #     GET/POST /api/watchlist, DELETE /api/watchlist/{ticker}
│   ├── chat.py              #     GET/POST /api/chat
│   └── system.py            #     GET /api/health (moved from main.py) + /api/{path:path} JSON 404
├── services/
│   ├── pricing.py           # exists: priced_tickers(), sync_priced_tickers()
│   ├── portfolio.py         # NEW Portfolio application service (lock + all mutations)
│   ├── trading.py           # NEW apply_trade(conn, ticker, side, qty, price, now) -> TradeResult
│   ├── valuation.py         # NEW value_portfolio(cash, positions, cache) -> PortfolioView
│   ├── watchlist.py         # NEW watchlist rows + prices (merges unpriced tickers as null)
│   ├── snapshots.py         # NEW record_snapshot, keep_ids (cleanup policy), downsample_by_time
│   └── chat.py              # NEW handle_chat(message, llm, portfolio, cache) -> AssistantMessage
├── llm/                     # NEW
│   ├── schema.py            #     LLMResponse, LLMTrade, LLMWatchlistChange (extra="forbid", all required)
│   ├── prompt.py            #     SYSTEM_PROMPT, build_messages(context, history, user_msg)
│   ├── client.py            #     LLMClient Protocol, LiteLLMClient, UnavailableLLMClient
│   ├── mock.py              #     MockLLMClient (PLAN §9 keyword table → JSON string)
│   └── factory.py           #     create_llm_client(settings)
├── tasks/                   # NEW
│   └── periodic.py          #     run_periodic(); snapshot_recorder(); snapshot_cleanup()
├── database/
│   ├── __init__.py          # exists: + transaction(immediate=True), busy_timeout pragma
│   ├── queries.py           # NEW SQL helpers that take conn (cash, positions, trades, snapshots, chat)
│   └── schema.sql           # exists (unchanged; trades/snapshots already indexed adequately)
└── market/                  # exists, unchanged except CONCERNS fixes
backend/static/              # Docker only: Next.js export copied here (gitignored locally)
backend/tests/
├── api/  services/  llm/  tasks/   # mirror app/ (empty dirs already present in the tree)
```

### Frontend

```
frontend/
├── next.config.ts           # output: 'export', images.unoptimized, no rewrites/headers/redirects
├── src/
│   ├── app/
│   │   ├── layout.tsx       # html/body, fonts, <Providers> (QueryClientProvider)
│   │   ├── page.tsx         # renders <Workstation/> ('use client' boundary)
│   │   └── globals.css      # Tailwind layers, flash keyframes, theme tokens
│   ├── lib/
│   │   ├── api/
│   │   │   ├── client.ts    # apiFetch(): same-origin, JSON, AbortController timeout, ApiError(status, detail)
│   │   │   ├── endpoints.ts # getPortfolio, postTrade, getHistory, postReset, watchlist*, chat*
│   │   │   └── types.ts     # TS mirrors of PLAN §8 shapes (single source on the FE side)
│   │   ├── market/
│   │   │   ├── ringBuffer.ts    # fixed-capacity Float64Array buffer (600), push/forEach/toSeries
│   │   │   ├── priceStream.ts   # EventSource singleton, status machine, parse → store + buffers
│   │   │   └── marketStore.ts   # Zustand vanilla store + hooks: usePrice, useStatus, useTick
│   │   ├── portfolio/
│   │   │   └── derive.ts        # pure: livePortfolio(cash, positions, prices) → totals, P&L, weights
│   │   └── format.ts            # money, pct, qty formatters
│   ├── hooks/
│   │   ├── queries.ts           # usePortfolioQuery, useWatchlistQuery, useHistoryQuery, useChatQuery
│   │   ├── mutations.ts         # useTrade, useAddTicker, useRemoveTicker, useReset, useSendChat
│   │   ├── useLivePortfolio.ts  # query data + usePrices → derive.ts (memoized)
│   │   └── useThrottledTick.ts  # 1 Hz tick for heavy charts (treemap, P&L live point)
│   ├── features/
│   │   ├── header/      (Header, ConnectionDot, ResetButton+confirm)
│   │   ├── watchlist/   (WatchlistPanel, WatchlistRow, AddTickerForm)
│   │   ├── chart/       (MainChart)
│   │   ├── heatmap/     (PortfolioHeatmap)
│   │   ├── pnl/         (PnlChart)
│   │   ├── positions/   (PositionsTable)
│   │   ├── trade/       (TradeBar)
│   │   └── chat/        (ChatPanel, MessageList, ActionChips, ChatInput)
│   └── components/      # dumb UI: Panel, Button, Sparkline (SVG path), FlashPrice, Skeleton, ErrorState
└── vitest.config.ts / tests colocated as *.test.tsx
```

### Structure Rationale

- **`api/` separate from `services/`:** routers stay thin and testable through HTTP. Services are tested without HTTP. This is the fix already recommended in `.planning/codebase/ARCHITECTURE.md` (Anti-Patterns: "Route modules placed next to streaming code").
- **`Portfolio` application service vs. pure domain functions:** the class owns concurrency (lock) and side effects on the market source. `trading.py`, `valuation.py` and `snapshots.py` stay pure and synchronous, so the PLAN §12 edge cases (selling more than owned, epsilon close, tier thinning) are plain unit tests with no event loop.
- **`llm/` isolated from `services/chat.py`:** the LLM package knows nothing about the database or trades. It turns messages into a validated `LLMResponse` or raises one of three errors. Chat orchestration (execution order, persistence, "nothing stored on failure") is a service concern.
- **Frontend `lib/` (framework-free) vs. `features/` (React):** stream parsing, ring buffers and portfolio math are plain TS, unit-tested without rendering. Features compose them.

---

## Architectural Patterns

### Pattern 1: One write path with an immediate-mode transaction plus an asyncio lock

**What:** Manual trades (`POST /api/portfolio/trade`) and AI trades (the chat service) both call `Portfolio.trade()`. That method takes a process-wide `asyncio.Lock`, opens **one** `BEGIN IMMEDIATE` transaction, reads the cached price, checks cash or shares, updates cash, upserts or deletes the position, inserts the trade, records the post-trade snapshot, and commits. After the commit, still under the lock, it awaits `sync_priced_tickers()` if the trade closed a position.

**Why both layers:**
- **The existing `connect()` does not protect the read-check-write.** Python's legacy `sqlite3` transaction mode only opens a transaction before `INSERT/UPDATE/DELETE`, not before `SELECT`. This was checked locally: after a `SELECT`, `conn.in_transaction` is `False`. Two concurrent trades can both read $10,000 cash and both pass the check. `BEGIN IMMEDIATE` (with `isolation_level=None`) takes the write lock before the read, so the check is serialized by SQLite whatever thread or connection runs it.
- **The asyncio lock** serializes the commit and the `await source.set_tickers(...)` that follows as one unit, and keeps reasoning simple ("one mutation at a time"). It must be created inside the lifespan, not at module import, so it binds to the running loop (pytest-asyncio uses a fresh loop per test).
- **Route handlers are `async def`.** They must `await` the market source and the LLM anyway. The DB work inside them is synchronous local SQLite (well under a millisecond per statement), so running it inline on the loop is cheaper and safer than the threadpool. This supersedes the "use plain `def` routes" suggestion in CONCERNS.md: `def` routes cannot await `sync_priced_tickers`, and they bring real thread concurrency onto SQLite.

**Example:**
```python
# database/__init__.py
@contextmanager
def transaction(db_path: Path | None = None, *, immediate: bool = True) -> Iterator[sqlite3.Connection]:
    """One explicit transaction. IMMEDIATE takes the write lock before the first read."""
    with closing(sqlite3.connect(db_path or DB_PATH, isolation_level=None)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 5000")
        conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
        try:
            yield conn
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        else:
            conn.execute("COMMIT")

# services/portfolio.py
class Portfolio:
    def __init__(self, cache: PriceCache, source: MarketDataSource) -> None:
        self._cache, self._source = cache, source
        self._lock = asyncio.Lock()          # constructed inside lifespan → bound to the running loop

    async def trade(self, ticker: str, side: Side, quantity: float) -> TradeResult:
        async with self._lock:
            price = self._cache.get_price(ticker)
            if price is None:
                raise TradeRejected(f"No price available for {ticker}")
            with transaction() as conn:
                result = trading.apply_trade(conn, ticker, side, quantity, price, utc_now_iso())
                snapshots.record(conn, valuation.total_value(conn, self._cache))  # skipped if any position unpriced
            if result.position_closed:
                await sync_priced_tickers(self._source)                         # after commit, never inside
            return result
```

**Trade-offs:** The lock means a 30-second LLM call must **not** be held under it. Chat calls the LLM first and takes the lock only per action (see Pattern 4). A single global lock is the right size for a single-user app. Multi-user would move to a per-user lock with no other change.

### Pattern 2: Lifespan-owned background tasks with a shared periodic runner

**What:** All long-running work is started and stopped by the lifespan, in dependency order. Starlette 1.x (locked at 1.10.0) supports only lifespan, not `on_event`.

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = app.state.settings
    init_db()                                            # 1. schema + seed, before any task (PLAN §7)
    cache = PriceCache()
    source = create_market_data_source(cache)            # 2. market source
    await source.start(priced_tickers())
    portfolio = Portfolio(cache, source)                 # 3. services (lock bound to this loop)
    app.state.update(price_cache=cache, market_source=source, portfolio=portfolio,
                     llm=create_llm_client(settings))
    tasks = [                                            # 4. background loops
        asyncio.create_task(run_periodic(portfolio.record_snapshot, 60, run_immediately=False),
                            name="snapshot-recorder"),
        asyncio.create_task(run_periodic(snapshot_cleanup, 3600, run_immediately=True),
                            name="snapshot-cleanup"),
    ]
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await source.stop()                              # reverse order
```

- `run_periodic` catches and logs exceptions per iteration, so one failed snapshot does not kill the loop. It re-raises `CancelledError`.
- Cleanup runs "at startup" as the task's first iteration, not before `yield`, so startup is not delayed by a large thinning pass.
- The snapshot recorder reads only. It goes through `Portfolio.record_snapshot()` (taking the lock) so a snapshot never lands between a trade's commit and its price-set sync.
- **Snapshot when prices are missing:** if any held position has no cached price (Massive just started, or a just-added ticker), skip the snapshot rather than writing an artificially low total. The same null rule makes `GET /api/portfolio` return `total_value: null`.
- **Cleanup is a pure function plus one transaction:** `keep_ids(rows, now) -> set[int]` buckets each row by age tier, slot-aligned to UTC (`floor(epoch / slot_seconds)`). It keeps the last row per slot, always the first and the latest row, and the DB wrapper runs `DELETE ... WHERE id NOT IN (...)` (or batched IDs) in one transaction. Idempotence follows from deterministic UTC slotting and is tested by running it twice.

### Pattern 3: Domain exceptions mapped once to `{"detail": str}`

**What:** Services raise typed domain errors. `api/errors.py` maps every error path to PLAN §8's single format. Routers contain no `try/except` for business rules.

| Raised by | Exception | Status |
|---|---|---|
| `Portfolio.trade` | `TradeRejected` (insufficient cash or shares, no cached price) | 400 |
| `Portfolio.remove_watch` | `NotOnWatchlist` | 404 |
| Pydantic/body/path validation | `RequestValidationError` (ticker format, side, quantity) | 422, `detail` = first error flattened to a string |
| `market.normalize_ticker` outside Pydantic | `InvalidTickerError` | 422 |
| `llm` client | `LLMFailed` (API error, malformed JSON, schema violation) | 502 |
| `llm` client | `LLMUnavailable` (no key, mock off) | 503 |
| `llm` client | `LLMTimeout` (`litellm.Timeout`) | 504 |
| Starlette routing | `HTTPException` (404/405) | as raised, `detail` coerced to `str` |
| anything else | `Exception` | 500 `"Internal server error"` (logged with a traceback) |

```python
def install_error_handlers(app: FastAPI) -> None:
    def detail(status: int, msg: str) -> JSONResponse:
        return JSONResponse(status_code=status, content={"detail": msg})

    @app.exception_handler(RequestValidationError)
    async def _validation(_, exc: RequestValidationError):
        err = exc.errors()[0]
        field = ".".join(str(p) for p in err["loc"] if p not in ("body", "path", "query"))
        return detail(422, f"{field}: {err['msg']}" if field else err["msg"])

    @app.exception_handler(StarletteHTTPException)
    async def _http(_, exc):          # keeps 404/405 in the same shape
        return detail(exc.status_code, str(exc.detail))

    for exc_type, status in ERROR_STATUS.items():   # {TradeRejected: 400, NotOnWatchlist: 404, ...}
        app.add_exception_handler(exc_type, lambda _, e, s=status: detail(s, str(e)))
```

Validation lives in Pydantic models so it is shared: `TradeRequest.ticker` uses a `field_validator` that calls `normalize_ticker` (a `ValueError` becomes a 422). `quantity` is `> 0` with a check of at most 4 decimal places (`abs(q * 1e4 - round(q * 1e4)) < 1e-6`). `side` is `Literal["buy", "sell"]`. **The chat service reuses the same `TradeRequest` model** to validate LLM trades, turning a `ValidationError` into a failed action result (not a 422), so AI and manual trades share one rulebook.

### Pattern 4: LLM client behind a Protocol, chosen once at startup

**What:**
```python
class LLMClient(Protocol):
    async def complete(self, messages: list[dict]) -> LLMResponse: ...

class LiteLLMClient:            # OPENAI_API_KEY set, LLM_MOCK != "true"
    async def complete(self, messages):
        try:
            resp = await litellm.acompletion(model="openai/gpt-6-luna", messages=messages,
                                             response_format=LLMResponse, reasoning_effort="low",
                                             timeout=30)
        except litellm.Timeout as e:
            raise LLMTimeout("The AI assistant timed out") from e
        except litellm.APIError as e:                       # incl. auth, rate limit, connection
            raise LLMFailed("The AI assistant is unavailable right now") from e
        return parse_llm_json(resp.choices[0].message.content)   # ValidationError → LLMFailed

class MockLLMClient:            # LLM_MOCK=true: PLAN §9 table, first match, case-insensitive
    async def complete(self, messages):
        return parse_llm_json(json.dumps(MOCK_TABLE.match(messages[-1]["content"])))

class UnavailableLLMClient:     # no key and no mock: the app runs, chat → 503
    async def complete(self, messages):
        raise LLMUnavailable("Chat requires OPENAI_API_KEY")
```

- **The mock goes through `parse_llm_json`**, so mock mode exercises the same parse **and** execution path as the real model (PLAN §9: "Its output goes through the same execution path"). LiteLLM's own `mock_response=` parameter exists, but it returns canned content without the keyword routing PLAN needs. A tiny in-house mock is simpler and keeps `litellm` off the import path in tests.
- **Schema for OpenAI strict mode:** `LLMResponse(message: str, trades: list[LLMTrade], watchlist_changes: list[LLMWatchlistChange])`, all fields required, `model_config = ConfigDict(extra="forbid")` (giving `additionalProperties: false`), `side: Literal["buy","sell"]`, `action: Literal["add","remove"]`. Keep numeric constraints **out** of the LLM schema and enforce them with `TradeRequest` afterwards. Strict-mode keyword support varies, and a rejected schema is a hard 400 from OpenAI.
- **Chosen at startup** into `app.state.llm`. Tests swap it with `app.dependency_overrides[get_llm]` or by building the app with `create_app(llm=FakeLLM())`.

**Chat orchestration (services/chat.py), in order:**
1. Build context, **outside the lock**: `valuation.value_portfolio(...)`, watchlist with live prices, last 20 `chat_messages` (oldest first). Past assistant actions are rendered into the history content, for example `"[Results: buy 10 AAPL failed: Insufficient cash]"`, so the model sees failures (PLAN §9).
2. `await llm.complete(messages)`. On any LLM error, raise. **Nothing executed, nothing stored.**
3. Cap the actions (for example 10 trades and 10 watchlist changes per reply; a prompt-injection guard from CONCERNS.md).
4. Execute `watchlist_changes` first, then `trades`, each through `Portfolio` (each call takes the lock and its own transaction, so they are independent). Catch `TradeRejected`, `NotOnWatchlist`, `InvalidTickerError` and `ValidationError` into `{status: "failed", error: str(e)}`. Unexpected exceptions become a logged `"Internal error"`.
5. Persist the user message and the assistant message (with an `actions` JSON) in one transaction, then return the assistant message.

### Pattern 5: Frontend — stream outside React, narrow selectors in, heavy charts throttled

**Problem:** about 2 events per second, each carrying every priced ticker. If prices live in React context or one big `useState` at the top, every event re-renders the whole tree: chat history, Recharts trees, the positions table. That is the re-render storm to avoid.

**Recommended store:** **Zustand v5 (vanilla `createStore` + `useStore` with selectors)** for streaming state, and **TanStack Query v5** for server state. Zustand's `subscribe`/`getState` work outside React, which suits an EventSource singleton. Selectors re-render a component only when the selected value changes by `Object.is`.

**Rules that keep render cost bounded:**
1. **One `set()` per SSE event**, never one per ticker.
2. **Structural sharing:** the `prices` record is rebuilt each event, but a ticker's row object is **reused** when its `price` and `timestamp` are unchanged. `usePrice("AAPL")` re-renders only the AAPL row.
3. **Ring buffers are mutable and non-reactive** (one per ticker, 600 slots, `Float64Array` for value and time). Consumers re-render on their ticker's row change and read the buffer. Append **only when the row's `timestamp` changed**. The SSE stream emits on every cache version bump (for example a watchlist add), so unchanged tickers repeat in those events, and a naive append would duplicate points.
4. **Selectors return primitives or stable references.** Anything returning a fresh object or array uses `useShallow` (required in v5, or the result is an infinite render loop).
5. **Heavy visualizations are throttled to about 1 Hz** via `useThrottledTick` (treemap, P&L live point) and use `isAnimationActive={false}` on all live Recharts series. The main chart can follow every tick, with animation off and 600 points.
6. **Price flash without React state:** `FlashPrice` keeps the previous **rounded** price in a ref. On a displayed-price change it removes and re-adds `flash-up`/`flash-down` on the DOM node (forcing a reflow between) to restart a ~500 ms CSS fade. This follows the `PriceUpdate.direction` caveat in CONCERNS.md: flash on a change in the displayed price, not on `direction`.
7. **Components that do not need prices never subscribe:** ChatPanel, AddTickerForm, ResetButton.

```ts
// lib/market/marketStore.ts
export const marketStore = createStore<MarketState>()(() => ({
  prices: {} as Record<string, PriceRow>, status: 'connecting' as ConnStatus, tick: 0,
}));
export const usePrice = (t: string) => useStore(marketStore, (s) => s.prices[t]);
export const useStatus = () => useStore(marketStore, (s) => s.status);

// lib/market/priceStream.ts (called from onmessage)
function applyEvent({ prices: rows }: { prices: PriceRow[] }) {
  const prev = marketStore.getState().prices;
  const next: Record<string, PriceRow> = {};
  let changed = Object.keys(prev).length !== rows.length;
  for (const row of rows) {
    const old = prev[row.ticker];
    if (old && old.timestamp === row.timestamp && old.price === row.price) { next[row.ticker] = old; continue; }
    next[row.ticker] = row; changed = true;
    buffers.get(row.ticker).push(Date.parse(row.timestamp), row.price);   // dedup by timestamp
  }
  if (changed) marketStore.setState((s) => ({ prices: next, tick: s.tick + 1 }));
}
```

**Connection status machine:** `onopen` gives `connected` (green). `onerror` with `readyState === CONNECTING` gives `reconnecting` (yellow). `readyState === CLOSED` (EventSource gives up on non-200 or a wrong content type) gives `disconnected` (red), plus a manual reconnect with backoff (1 s up to 15 s). **Do not infer staleness from silence:** server keep-alives are SSE comments, which never fire `onmessage`, and in Massive EOD mode prices legitimately do not change for hours.

**Live portfolio derivation:** `useLivePortfolio()` combines `usePortfolioQuery()` (cash, positions, avg cost; the source of truth after each mutation) with live prices, using the pure function `derive.ts` `livePortfolio(cash, positions, prices)`. A position whose ticker has no live price falls back to the API's `current_price`. If both are null, its value is null and the header shows "—" for total value, matching the backend null rule. Header, PositionsTable, Heatmap and PnlChart all use this hook. Recomputing for about 10 positions at 2 Hz is negligible.

**Server state and invalidation map (TanStack Query):**

| Mutation | Invalidate |
|---|---|
| `POST /api/portfolio/trade` | `portfolio`, `history` |
| `POST /api/watchlist`, `DELETE /api/watchlist/{t}` | `watchlist` |
| `POST /api/chat` | `chat` (or append the response), `portfolio`, `watchlist`, `history` |
| `POST /api/portfolio/reset` | everything; also clear ring buffers for tickers no longer priced |

`history` also uses `refetchInterval: 60_000`, matching the recorder cadence. The P&L chart appends the live total from `useLivePortfolio` as its last point, so its right edge matches the header (PLAN §10).

---

## Data Flow

### Request Flow (manual trade)

```
TradeBar submit
  → useTrade.mutate({ticker, side, quantity})
  → apiFetch POST /api/portfolio/trade
  → api/portfolio.py: TradeRequest validation (422 on bad input)
  → Portfolio.trade(): lock → cache.get_price → transaction(IMMEDIATE):
        check cash/shares → update cash → upsert/delete position → insert trade → snapshot → COMMIT
     → sync_priced_tickers() if the position closed
  ← 200 {ticker, side, quantity, price, executed_at, cash_balance}   |   400 {"detail": "Insufficient cash"}
  → onSuccess: invalidate ['portfolio'], ['history'] → header, positions, heatmap and P&L refresh
```

### AI chat flow

```
ChatInput → useSendChat (optimistic user bubble, spinner, ~40 s client timeout)
  → POST /api/chat → services/chat.handle_chat
       context + 20 history msgs ─► llm.complete() ─► LLMResponse      (failure → 502/503/504, nothing stored)
       for change in watchlist_changes: Portfolio.add_watch/remove_watch → result
       for trade in trades:             TradeRequest validate → Portfolio.trade → result
       transaction: insert user msg + assistant msg(actions JSON)
  ← {role:"assistant", content, actions:{watchlist_changes:[...], trades:[...]}, created_at}
  → render inline action chips (executed / failed + reason); invalidate portfolio/watchlist/history
  → new tickers already appear in the SSE stream (the simulator prices on add)
```

### Price flow (exists; the frontend side is new)

```
Simulator/Massive ─► PriceCache.update (version++) ─► SSE generator (version changed) ─► data: {"prices":[...]}
  ─► priceStream.applyEvent ─► ring buffers (dedup by ts) + marketStore.setState (once)
  ─► subscribed components only: WatchlistRow(t), Sparkline(t), MainChart(selected), Header total,
     PositionsTable rows; Heatmap and P&L live point at ~1 Hz
```

### Priced-set synchronization (backend invariant)

```
watchlist add     → commit → await source.add_ticker(t)        (simulator: priced immediately; Massive: null until poll)
watchlist remove  → commit → await sync_priced_tickers(source) (a held ticker stays priced)
sell to zero      → commit → await sync_priced_tickers(source)
reset             → commit → await sync_priced_tickers(source)
buy               → nothing (the ticker must already be priced, or the trade is rejected)
```
All of these live inside `Portfolio` methods, so no router or chat code can forget the sync (CONCERNS.md "Fragile Areas").

### Startup and shutdown order

```
init_db → PriceCache → source.start(priced_tickers) → Portfolio(lock) → LLM client → tasks(recorder, cleanup) → serve
shutdown: cancel tasks → await them → source.stop
```

---

## Static Frontend Serving (same origin)

**Recommendation:** use FastAPI's built-in `app.frontend("/", directory=STATIC_DIR)` (added in FastAPI 0.138; the project locks **0.168.1**) instead of a hand-rolled `StaticFiles` mount and catch-all.
- Path operations are always matched first, so `/api/*` and `/api/stream/prices` are unaffected regardless of registration order.
- With `fallback="auto"`, a missing browser navigation returns Next's exported `404.html` with status 404. Missing JS/CSS returns plain 404. Non-GET methods return 404.
- **Register it only when the directory exists** (`STATIC_DIR` from `Settings`: `/app/static` in Docker, `frontend/out` locally if built). Backend tests and API-only dev then run without a frontend build. Alternatively pass `check_dir=False`.
- **Add an explicit `@router.api_route("/api/{path:path}", methods=[...])` that raises 404.** This guarantees that an unknown API path returns `{"detail": "Not Found"}` JSON and never an HTML page, even to a browser.
- Next config: `output: 'export'`, `images: { unoptimized: true }`, **no** `rewrites`/`redirects`/`headers` (unsupported with export, and they error under `next dev` too). The app is a single route (`/`), so `trailingSlash` doesn't matter.

**Dev workflow:** two processes. Run `uv run uvicorn app.main:app --reload` on 8000 and `next dev` on 3000, with `NEXT_PUBLIC_API_BASE=http://localhost:8000` (empty in production builds, giving same-origin). Add `CORSMiddleware` **only** when a `CORS_ORIGINS` env var is set (dev). Do not rely on Next dev rewrites to proxy SSE: rewrites are incompatible with `output: 'export'`, and community reports show dev proxies buffering event streams (LOW confidence on the buffering specifics, but avoiding the proxy removes the question). A second loop is also valid: `npm run build` and let FastAPI serve `frontend/out`. Use it before every E2E run.

---

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 1 user (target) | Everything above: one process, one global mutation lock, SQLite WAL, in-memory cache |
| A few hundred tickers | Serialize the SSE payload once per version and share it across clients (CONCERNS.md). Batch Massive snapshot URLs |
| Multi-user (out of scope) | Per-user locks. `user_id` is already in every table. Prices stay shared. A move to multiple workers needs the cache and market task out of process (e.g. Redis pub/sub) |

### Scaling Priorities

1. **First bottleneck: browser render cost**, not the server. Pattern 5's rules (selectors, throttled charts, animation off) are what matter.
2. **Second: SSE per-client work.** Today each client copies the snapshot every 50 ms. The CONCERNS fix (read the version first, serialize once per version) is cheap and should land in the foundation phase.

---

## Anti-Patterns

### Anti-Pattern 1: Check-then-write across separate `connect()` blocks (or in legacy implicit-transaction mode)
**What people do:** Read cash in one helper (its own connection), then update cash and position in another. Or rely on `with connect()` assuming the `SELECT` is inside the transaction.
**Why it's wrong:** Python's sqlite3 legacy mode does not begin a transaction before `SELECT` (verified locally). Overlapping manual and AI trades can double-spend.
**Do this instead:** `transaction(immediate=True)` around the whole read-check-write, passing `conn` into every `queries.py` helper, inside `Portfolio`'s lock.

### Anti-Pattern 2: Holding the mutation lock across the LLM call
**What people do:** Wrap all of `handle_chat` in the lock "for safety".
**Why it's wrong:** It blocks every manual trade, watchlist edit and snapshot for up to 30 s.
**Do this instead:** Call the LLM unlocked. Take the lock per executed action.

### Anti-Pattern 3: Prices in React context, or the whole store selected at the root
**What people do:** `<PricesContext.Provider value={prices}>` or `const state = useStore(store)` in `Workstation`.
**Why it's wrong:** The whole tree re-renders 2×/s, including Recharts and the chat transcript. The result is jank and dropped flash animations.
**Do this instead:** Zustand selectors per ticker or per field. Ring buffers outside React state. Throttled heavy charts.

### Anti-Pattern 4: Creating `EventSource` (or touching `window`) at module scope
**What people do:** `const es = new EventSource('/api/stream/prices')` at the top of a module.
**Why it's wrong:** `next build` prerenders the page in Node, where `EventSource` is undefined, so the build fails. Under React StrictMode in dev, effects double-mount and open two streams.
**Do this instead:** Open it in a `useEffect` through a ref-counted singleton (`priceStream.connect()` returns a release function).

### Anti-Pattern 5: Forgetting `sync_priced_tickers`, or calling it inside the transaction
**What people do:** Call it from routers ad hoc, or before the commit.
**Why it's wrong:** Stale or missing prices for held tickers. Calling it before the commit reads the old DB state.
**Do this instead:** Only `Portfolio` methods mutate. Each awaits the sync after its commit.

### Anti-Pattern 6: The mock bypasses parsing and execution
**What people do:** `if LLM_MOCK: return canned_response_dict` straight from the router.
**Why it's wrong:** E2E tests then do not cover the real execute-and-persist path. PLAN requires the same path.
**Do this instead:** `MockLLMClient` returns JSON that goes through `parse_llm_json` and then the normal chat orchestration.

### Anti-Pattern 7: Appending every SSE row to the ring buffer
**What people do:** Push every row of every event.
**Why it's wrong:** Events fire on any cache version change (a watchlist add, a Massive poll), so unchanged tickers would get duplicate flat points and sparklines would compress unevenly.
**Do this instead:** Append only when the row's `timestamp` differs from the last appended one.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| OpenAI via LiteLLM (`gpt-6-luna`) | `litellm.acompletion(response_format=LLMResponse, reasoning_effort="low", timeout=30)` behind `LLMClient` | Map `litellm.Timeout` → 504, other `litellm` errors (they subclass OpenAI types) → 502, parse failure → 502, no key → 503. Never log the key or full prompts |
| Massive (Polygon) | Exists (`market/massive_source.py`) | Watchlist adds give `price: null` until the next poll. The watchlist service must merge unpriced tickers as null |
| Browser EventSource | Exists server-side | Built-in retry (`retry: 2000` already sent). Handle `CLOSED` with a manual backoff |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `api` ↔ `services` | Direct async calls. Domain exceptions bubble to `api/errors.py` | Routers never write SQL |
| `services/chat` ↔ `services/portfolio` | Direct calls to `Portfolio` methods | Guarantees one rulebook for AI and manual actions |
| `services` ↔ `market` | `PriceCache.get_price` (sync read), `MarketDataSource.add_ticker` / `set_tickers` (await) | Market never imports services |
| `services` ↔ `llm` | `LLMClient.complete(messages) -> LLMResponse` | llm never imports database |
| `tasks` ↔ `services` | `Portfolio.record_snapshot()`, `snapshots.cleanup()` | Owned and cancelled by the lifespan |
| Frontend `lib/market` ↔ `features` | Zustand selectors and ring-buffer reads | `features` never touch EventSource |
| Frontend `hooks` ↔ backend | `lib/api/endpoints.ts` only | `types.ts` mirrors PLAN §8. A contract drift shows up as a TS error in one place |
| E2E (`test/`) ↔ frontend | `data-testid` attributes | Decide the naming convention in the first frontend phase so Playwright selectors are stable |

---

## Suggested Build Order (dependency-driven)

```
            ┌──────────────────────────┐
            │ 1. Backend foundation    │  (config, transaction helper, queries, error handlers,
            │    + CONCERNS fixes      │   api/deps, system router, JSON /api 404, frontend mount)
            └────────────┬─────────────┘
                         │
            ┌────────────▼─────────────┐          ┌───────────────────────────────┐
            │ 2. Portfolio & watchlist │          │ 3a. Frontend shell + live      │  (needs only the
            │    API + snapshots       │          │     market (SSE exists today)  │   existing SSE)
            │    (recorder, history)   │          └──────────────┬────────────────┘
            └──┬──────────────┬────────┘                         │
               │              │                                  │
   ┌───────────▼───┐   ┌──────▼──────────────┐    ┌──────────────▼───────────────┐
   │ 2b. Snapshot  │   │ 4a. Chat backend    │    │ 3b. Frontend portfolio panels │ (needs 2 + 3a)
   │ cleanup task  │   │ (mock first, then   │    │  trade bar, positions,        │
   │ (independent) │   │  LiteLLM)           │    │  heatmap, P&L, reset, wl CRUD │
   └───────────────┘   └──────┬──────────────┘    └──────────────┬───────────────┘
                              └──────────────┬───────────────────┘
                                   ┌─────────▼──────────┐
                                   │ 4b. Chat panel     │
                                   └─────────┬──────────┘
                                   ┌─────────▼──────────────────────┐
                                   │ 5. Packaging + E2E (Docker,    │
                                   │    scripts, Playwright)        │
                                   └────────────────────────────────┘
```

1. **Backend foundation** (small, unblocks everything): `config.py`; `transaction(immediate=True)` + `busy_timeout`; `queries.py` (conn-arg helpers); `errors.py` + `api/errors.py` (all handlers, with tests for 422 string detail and JSON 404 under `/api`); `api/deps.py` (move the helpers out of `main.py`); `api/system.py`; conditional `app.frontend`; `create_app()` factory. Fold in the four PROJECT.md fixes (seed order, `rich` isolation, version-first SSE, 403 classification), since later code builds on them.
2. **Portfolio and watchlist API:** `valuation.py` → `trading.py` (pure, exhaustive unit tests) → `Portfolio` service (lock, sync, snapshot-after-trade, reset) → routers → snapshot recorder task → `GET /history` with `downsample_by_time`. Exit criterion: every PLAN §8 portfolio and watchlist shape and status code is covered by an API test.
   - **2b. Snapshot cleanup** depends only on the snapshots table. It can be its own small phase or a final plan of phase 2, and can run in parallel with 3 and 4.
3. **Frontend.** **3a** can start in parallel with phase 2, because the SSE stream already exists: scaffold (Next export, Tailwind theme, Providers), `lib/api` client, `ringBuffer`, `priceStream`, `marketStore`, Header (status dot), Watchlist rows with FlashPrice and Sparkline, MainChart. **3b** needs the phase 2 endpoints: TradeBar, PositionsTable, Heatmap, PnlChart, watchlist add/remove, Reset with confirmation, `useLivePortfolio`, loading, empty and error states. End by building the export and checking it is served by FastAPI at `http://localhost:8000`, which de-risks packaging.
4. **Chat.** **4a** (backend) needs only `Portfolio` from phase 2: `llm/schema.py` → `MockLLMClient` + `parse_llm_json` → `services/chat.py` → routers → `LiteLLMClient` last (real-model smoke test). **4b** (panel) needs 3b's invalidation hooks and 4a's endpoints.
5. **Packaging and E2E:** multi-stage Dockerfile (Node build → copy `out/` to `/app/static`), compose with `name: finally-data`, start/stop scripts, Playwright suite against a volume-less container with `LLM_MOCK=true`. It depends on everything. Because the frontend mount was wired in phase 1 and verified in phase 3, this phase is mostly configuration.

**Ordering rationale:**
- The `Portfolio` service is the hub: chat, the frontend portfolio panels and E2E all depend on its rules and shapes. Building it before chat prevents two trade paths from emerging.
- The error format and transaction helper come first because every later router and service uses them. Retrofitting the error format across routers later is churn.
- The frontend market layer (3a) has no dependency on phase 2, which gives a parallel lane. It is also where the "feels live" core value is proven early.
- Chat backend and frontend panels (3b/4a) are parallelizable once phase 2 lands.

**Research flags for later phases:**
- Phase 4a: confirm the `gpt-6-luna` strict-schema behaviour through LiteLLM (accepted JSON-schema keywords, whether `response_format=PydanticModel` sends `strict: true`), and the exact exception class raised on a timeout under `acompletion`. Run a real-model smoke test before closing the phase.
- Phase 3a/3b: Recharts performance with 600-point series at 2 Hz and Treemap re-render cost. Measure with the React Profiler. The throttle values above are starting points.
- Phase 5: Node 26 slim base image availability and `npm ci` reproducibility. Check that uvicorn does not buffer SSE (`X-Accel-Buffering` is already set).
- Phases 1–2: standard patterns. No further research needed.

---

## Sources

- Existing code, read directly (HIGH): `backend/app/main.py`, `backend/app/database/__init__.py`, `backend/app/services/pricing.py`, `backend/app/market/{cache,stream,interface,models,simulator}.py`, `backend/uv.lock` (fastapi 0.168.1, starlette 1.10.0, pydantic 2.14.4)
- `.planning/codebase/ARCHITECTURE.md`, `STRUCTURE.md`, `CONCERNS.md`; `planning/PLAN.md`; `.planning/PROJECT.md`
- Local experiment (HIGH): Python sqlite3 `in_transaction` is `False` after `SELECT` in legacy mode and `True` after `BEGIN IMMEDIATE` with `isolation_level=None`
- FastAPI handling errors / overriding `RequestValidationError`: https://fastapi.tiangolo.com/tutorial/handling-errors/ (Context7, MEDIUM)
- FastAPI `app.frontend()` fallback and route priority: https://fastapi.tiangolo.com/tutorial/frontend/ and https://fastapi.tiangolo.com/reference/apirouter/ (Context7 + official page, MEDIUM). The 0.138.0 introduction is from release-notes search results (https://fastapi.tiangolo.com/release-notes/) and is LOW on its own, but consistent with the locked 0.168.1
- Next.js static export unsupported features: https://nextjs.org/docs/app/guides/static-exports (Context7, MEDIUM)
- LiteLLM structured outputs (`response_format` = Pydantic model), `mock_response`, exception mapping: https://docs.litellm.ai/docs/completion/json_mode, https://docs.litellm.ai/docs/completion/mock_requests, https://docs.litellm.ai/docs/exception_mapping (Context7, MEDIUM)
- Zustand v5 vanilla store, `subscribe`, `useShallow`: https://zustand.docs.pmnd.rs/reference/apis/create-store.html, https://zustand.docs.pmnd.rs/reference/hooks/use-shallow.html (Context7, MEDIUM)
- TanStack Query invalidation from mutations: https://github.com/tanstack/query/blob/main/docs/framework/react/guides/invalidations-from-mutations.md (Context7, MEDIUM)
- SSE buffering through dev proxies: community threads, e.g. https://github.com/vercel/next.js/discussions/48427 (WebSearch, LOW; used only to justify avoiding the proxy)

---
*Architecture research for: AI trading workstation (FinAlly), subsequent milestone on top of the existing market-data core*
*Researched: 2026-12-14*
