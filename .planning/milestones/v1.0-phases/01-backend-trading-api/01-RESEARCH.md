# Phase 1: Backend Trading API - Research

**Researched:** 2026-12-15
**Domain:** FastAPI 0.168.1 + stdlib `sqlite3` service layer (trading, watchlist, reset, snapshots) on top of the existing market-data core
**Confidence:** HIGH. Every recommendation was checked against the live code in `backend/` and, where it matters, run as a local experiment on the installed packages. The experiments' results appear below.

## Summary

Phase 1 turns the existing market-data core (`PriceCache`, `MarketDataSource`, SSE stream, `init_db()`) into a full trading API. No new third-party packages are needed. FastAPI 0.168.1, Starlette 1.10.0, Pydantic 2.14.4 and stdlib `sqlite3` cover everything. The work is precise wiring, and the risks are well understood:

1. **Lost updates.** The existing `connect()` does not protect a read-check-write. A local experiment ran 20 overlapping $190 buys against $1,000 cash through `connect()`. All 20 "succeeded" and the final cash was a wrong $810. The same experiment with `BEGIN IMMEDIATE` gave exactly 5 successes and $50 cash.
2. **Event-loop blocking.**
3. **The priced-ticker set drifting** away from watchlist ∪ positions.
4. **Float rounding.**
5. **HTML leaking into `/api/*` 404s once the frontend is served.** Verified: both `app.frontend()` and a `StaticFiles` mount return `404.html` as HTML for `GET /api/nope`.

**Both open decisions are settled below with evidence:**

- **Open Decision 5 (DB access from async routes):** routes are `async def`. Every database unit of work runs in `await asyncio.to_thread(...)`, called **only inside the service layer**, under one `asyncio.Lock`. The post-commit `source.set_tickers(...)` call runs back on the loop.
- **Open Decision 7 (static serving):** `app.frontend("/", directory=static_dir)`, registered only when `static_dir/index.html` exists, plus an explicit `/api/{path:path}` JSON-404 catch-all.

**Primary recommendation:** build in three dependency-ordered plans:

1. **Foundation:** DB path env var and test isolation, the `transaction()` helpers, seed order, error handlers, the `/api` catch-all, guarded frontend serving, logging, and the three market fixes.
2. **Pure domain functions:** Decimal trade math, null-propagating valuation, snapshot `keep_ids` and `downsample_by_time`, each with exhaustive unit tests.
3. **The `Portfolio` service, routers, lifespan tasks and API tests:** includes the concurrency test and an "SSE keeps ticking during a slow DB call" test.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Request validation (ticker, side, quantity) | API / Backend (Pydantic models in `api/schemas.py`) | — | One shared `Ticker` type and `TradeRequest` model, reused by Phase 3 chat |
| Trade rules, cash and share checks, avg cost | API / Backend (`services/trading.py`, pure) | Database (one `BEGIN IMMEDIATE` transaction) | Rules are pure Decimal math. Atomicity is the database's job |
| Serializing mutations + priced-set sync | API / Backend (`services/portfolio.py` `Portfolio`) | Market source (`set_tickers`) | The only write path (FOUND-06). It owns the `asyncio.Lock` and the post-commit sync |
| Valuation (null-propagating) | API / Backend (`services/valuation.py`, pure) | In-memory `PriceCache` | Shared by `GET /api/portfolio`, snapshots, and chat context in Phase 3 |
| Persistence | Database / Storage (SQLite WAL, `finally.db`) | — | Schema unchanged. Only helpers are added |
| Live prices | In-process cache (`PriceCache`) | Market source task | Already built. Read-only for this phase, apart from `set_tickers` |
| Error format `{"detail": str}` | API / Backend (`api/errors.py`) | — | One place maps domain, validation, HTTP and unexpected errors |
| Static frontend at `/` | API / Backend (`app.frontend`) | CDN / Static (n/a) | Single origin, single port (PLAN §3) |
| Periodic snapshot + hourly cleanup | API / Backend (lifespan-owned asyncio tasks) | Database | PLAN §7: an in-app background task, not cron |

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| FIX-01 | Fresh DB seeds watchlist in PLAN order | Root cause verified: identical `added_at` + `ORDER BY added_at, ticker` (database/__init__.py:71). Fix: `ORDER BY added_at, rowid` + shared `seed_defaults(conn)` used by init and reset (§Pattern 6) |
| FIX-02 | Invalid Massive key logged as auth/config error | **Probe verified**: an unknown key returns **HTTP 401** `{"status":"ERROR",...,"error":"Unknown API Key"}` on both endpoints. The current code already routes 401 to `log.error`. Fix = distinct auth / entitlement / rate-limit / transient messages, the provider's `error` text in the log, and caplog tests (§Pattern 9) |
| FIX-03 | SSE does not copy the snapshot per client per tick | Version-first check + one serialization per version shared through a `WeakKeyDictionary` memo (§Pattern 8) |
| FIX-04 | Server runs without `rich` | Server import chain already avoids `demo.py`. Add a subprocess test with `sys.modules["rich"] = None` that imports every `app` module except `app.market.demo`, plus a friendly `SystemExit` in `demo.py` (§Pattern 10) |
| FOUND-01 | `{"detail": "<string>"}` everywhere, JSON 404 under `/api` | Experiment verified handler set + catch-all (§Pattern 3, §Pattern 7) |
| FOUND-02 | `BEGIN IMMEDIATE` on every read-check-write | `transaction()` helper; experiment: 5/20 vs 20/20 successes (§Pattern 1) |
| FOUND-03 | DB/LLM work never blocks the loop | `asyncio.to_thread` in services; measured loop lag max 0.38 ms (thread) vs 2.0 ms (inline) (§Open Decision 5) |
| FOUND-04 | Configurable DB path; tests never touch real DB | `FINALLY_DB_PATH` env + autouse conftest fixture + startup log (§Pattern 5) |
| FOUND-05 | Static export at `/`, `/api/*` wins, starts without a build | `app.frontend` behind an `index.html` existence check (§Open Decision 7) |
| FOUND-06 | One service layer owns all writes + re-syncs priced set | `Portfolio` class with lock, `to_thread` units of work, unconditional post-commit `set_tickers` (§Pattern 2) |
| PORT-01 | `GET /api/portfolio` with null-propagating values | `valuation.value_portfolio()` (§Pattern 4) |
| PORT-02 | Buy at cached price, PLAN response shape | `trading.apply_trade()` (§Code Examples) |
| PORT-03 | Sell; delete position at zero | Decimal quantize to 4 dp, delete when `< 0.00005` |
| PORT-04 | Weighted avg cost on buy; unchanged on sell | Decimal math, stored at full precision |
| PORT-05 | Fill at cached price rounded to cents | `Decimal(str(round(entry.price, 2)))`, byte-for-byte the SSE value (models.py `to_dict`) |
| PORT-06 | 400 for cash/shares/no price; 422 for malformed input | `TradeRejected` → 400; Pydantic `strict` + `allow_inf_nan=False` + 4-dp validator → 422 (experiment verified `true`, `"10"`, `NaN`, `Infinity`, `1e-5` all rejected) |
| PORT-07 | Reset in one transaction + one snapshot | `reset` unit of work reuses `seed_defaults(conn)` |
| PORT-08 | Held tickers stay priced | Unconditional `set_tickers(priced_tickers)` after every committed mutation |
| WATCH-01 | `GET /api/watchlist` with prices | `PriceUpdate.to_dict()` subset or nulls |
| WATCH-02 | Add (normalize, validate, idempotent) | `Ticker = Annotated[str, AfterValidator(normalize_ticker)]` (experiment: `" brk.b "` → `BRK.B`; `TOOLONG` → 422) + `INSERT OR IGNORE` |
| WATCH-03 | New ticker priced immediately (simulator) | `SimulatorDataSource.add_ticker` writes the cache synchronously (simulator.py:143-145) |
| WATCH-04 | Delete 204 / 404 | `NotOnWatchlist` → 404; `response_class=Response` for a clean 204 |
| SNAP-01 | 60 s snapshots + after each trade | Lifespan task + snapshot inside the trade transaction |
| SNAP-02 | Skip snapshot / null total when a held price is missing | `value_portfolio` returns `total_value=None` and the recorder skips |
| SNAP-03 | History ≤ 500 points, time-spaced, first + latest | `downsample_by_time` (prototype verified: first/latest kept, ascending) |
| SNAP-04 | Tiered cleanup, UTC slots, idempotent, one transaction | `keep_ids(rows, now)` (prototype on 20,000 random rows: idempotent, first/latest kept) |
</phase_requirements>

<user_constraints>
## User Constraints

No CONTEXT.md exists for this phase. The user chose to plan without `/gsd-discuss-phase`. The binding constraints are:

### Locked (from PLAN.md, CLAUDE.md and the approved deviations in REQUIREMENTS.md / PROJECT.md Key Decisions)
- API shapes, status codes, trade rules, snapshot rules and the error table follow `planning/PLAN.md` §7-8 **exactly**. They are the contract with the frontend and E2E agents.
- Approved deviations that apply to this phase:
  - **PORT-05:** fill at the cached price rounded to cents.
  - **SNAP-02:** skip the snapshot and return `total_value: null` when a held ticker is unpriced.
- Single uvicorn worker, one event loop. The price cache lives in process memory.
- Stack: FastAPI + uv (Python 3.12), plain `sqlite3` (no ORM), no new dependencies beyond the plan.
- Without `OPENAI_API_KEY`, everything except chat works. Chat itself is not in this phase.

### Claude's Discretion (researched below, with a recommendation for each)
- Open Decision 5: DB access from async routes → **`asyncio.to_thread` inside the service layer**
- Open Decision 7: static serving → **`app.frontend` + `/api` catch-all, registered only when the build exists**
- Module layout, error message wording, output rounding of `avg_cost`, position ordering

### Deferred (OUT OF SCOPE for Phase 1)
- Chat routes and LLM integration (Phase 3). The service API must be **usable** by the Phase 3 chat executor, but no chat code ships now.
- Dockerfile, scripts and E2E (Phase 4). Phase 1 only makes the backend ready for them: DB path env var, static dir and `--no-dev` safety.
- Frontend (Phase 2)
</user_constraints>

## Project Constraints (from CLAUDE.md)

- **Contract:** PLAN.md §8 shapes, status codes, trade rules and snapshot rules are exact. All successful responses are `200`, except `DELETE`, which returns `204` with no body. Every error is `{"detail": "Human-readable message"}`.
- **Single worker:** never add workers or a second event loop. The design assumes one process and one loop.
- **Conventions** (from `.claude/CLAUDE.md`):
  - Module docstring on every file. Many files start with a `# backend/app/...` path comment.
  - Module-level `log = logging.getLogger(__name__)` (named `log`, not `logger`), with `%s` lazy formatting.
  - Frozen slotted dataclasses for records.
  - `X | None`, `datetime.UTC` and `collections.abc` imports.
  - Explicit return types.
  - Public names declared in `__all__` in package `__init__.py` files.
  - `# --- section ---` dividers.
  - Cite the plan as `(PLAN.md §N)`.
  - Keyword-argument tunables with defaults so tests can shrink timing.
  - Dependency injection for I/O (`db_path: Path | None`, `transport`, `today`).
- **Database access:** use the `connect()` context manager, parameterized SQL, and a `user_id: str = DEFAULT_USER` keyword argument. (This phase adds `transaction()` for writes. See Pattern 1.)
- **Errors:** domain errors are small `ValueError` subclasses mapped to HTTP codes at the API layer. Background loops never let exceptions escape.
- **Ruff:** `line-length = 100`, `target-version = "py312"`, rules `E, F, W, I, UP, B`. Run `ruff check` and `ruff format` before committing.
- **Security:** never log API keys or put them in URLs. Publish only on `127.0.0.1` (Phase 4).
- **GSD workflow:** file edits go through GSD commands (planner/executor concern).

## Standard Stack

### Core (all already locked; no new installs)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| FastAPI | 0.168.1 | Routing, validation, exception handlers, `app.frontend()` | Already locked [VERIFIED: `.venv` `fastapi.__version__` = `0.168.1`] |
| Starlette | 1.10.0 | `HTTPException`, `StreamingResponse`, lifespan | Transitive, locked [VERIFIED: installed] |
| Pydantic | 2.14.4 | Request models, `AfterValidator`, `strict`, `allow_inf_nan` | Transitive, locked [VERIFIED: installed]. App code will import it directly, so **declare it** in `pyproject.toml` |
| `sqlite3` (stdlib) | SQLite 3.50.4 locally | Persistence, `BEGIN IMMEDIATE`, WAL | Plan mandates SQLite, no ORM [VERIFIED: `sqlite3.sqlite_version`] |
| `decimal` (stdlib) | — | Exact 4-dp quantity and 2-dp money math | Avoids float dust (Pitfall 4) |
| `asyncio.to_thread` (stdlib) | — | Run sync DB units of work off the loop | FOUND-03 |

### Supporting (dev, already present)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pytest / pytest-asyncio | 9.2.0 / `>=0.24` | `asyncio_mode = "auto"` | All tests |
| httpx `ASGITransport` | 0.29.0 | In-process API tests (does **not** run lifespan, so tests enter `lifespan(app)` manually, as `tests/test_app.py` already does) | Route tests |
| `tests/asgi.py::read_stream` | in repo | Drives the endless SSE response | "SSE keeps ticking" and serialize-once tests |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `asyncio.to_thread` per unit of work | Inline sync SQLite in `async def` (research ARCHITECTURE.md) | Measured inline cost is ~0.5 ms per trade and 54 ms for a 50k-row cleanup, so it is acceptable in practice. But it violates FOUND-03's literal "never blocks", and it makes `BEGIN IMMEDIATE` untestable, because everything is serialized by the single thread anyway. **Rejected** |
| `app.frontend()` | `app.mount("/", StaticFiles(html=True))` registered last | Order-dependent and shadows routes if registered early. Both need the `/api` catch-all. **Rejected** |
| `PRAGMA busy_timeout` via SQL | `sqlite3.connect(timeout=5)` | Equivalent. Use `timeout=5.0` on connect, which is simpler |
| Pydantic-settings / dotenv | `os.environ` read in one place | No new dependency. The project convention is to read `os.environ` directly |

**Installation:** none. Optional hygiene (needs network for `uv lock`; allowed hosts `pypi.org`, `files.pythonhosted.org`):
```toml
# backend/pyproject.toml  [project].dependencies
"fastapi>=0.168.1",   # app.frontend() is used; verified present in 0.168.1
"pydantic>=2.11",     # imported directly by app/api/schemas.py
```

**Version verification:** versions were read from the installed `.venv` this session (`fastapi 0.168.1, starlette 1.10.0, pydantic 2.14.4, uvicorn 0.57.0`).

## Package Legitimacy Audit

No external packages are installed in this phase. Pydantic is already in `uv.lock` as a FastAPI dependency. Declaring it explicitly changes no resolution.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none new) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Open Decision 5: DB access from async routes. Recommendation: `asyncio.to_thread` inside services

**Decision:** All route handlers are `async def`. Routes never touch SQL. Each `Portfolio` method:

1. Takes `self._lock` (an `asyncio.Lock` created in the lifespan).
2. Reads what it needs from `PriceCache` on the loop.
3. Runs **one** sync unit of work with `await asyncio.to_thread(fn, ...)`. The unit opens its own connection, runs `BEGIN IMMEDIATE`, commits, and returns a plain result that includes the post-commit priced-ticker set.
4. Calls `await self._source.set_tickers(result.priced)` on the loop.
5. Releases the lock.

**Evidence (local experiment, WAL, this machine):**

| Measurement | Inline on loop | `asyncio.to_thread` |
|---|---|---|
| Trade-shaped transaction (8 statements + COMMIT) | median 0.52 ms, max 0.94 ms | per-call 0.58 ms |
| Event-loop lag while running 300 trades | p50 1.43 ms, **max 2.0 ms** | p50 0.06 ms, **max 0.38 ms** |
| Cleanup: delete 45k of 50k snapshot rows, one transaction | 54 ms | (same work, off the loop) |
| 20 overlapping $190 buys, $1,000 cash, legacy `connect()` | — | **20 succeeded, final cash $810 (lost updates)** |
| Same with `BEGIN IMMEDIATE` | — | **5 succeeded, final cash $50 (correct)** |

**Why `to_thread` and not inline:**

- **FOUND-03 says "never blocks".** fsync latency on a Docker volume and a first cleanup pass over a large history are unbounded on slow disks.
- **It makes FOUND-02 meaningful and testable.** With inline execution the single thread serializes everything, so a `BEGIN IMMEDIATE` regression would never show up in a test.
- **The thread-safety prerequisites already hold:**
  - `PriceCache` guards every read and write with a `threading.Lock` (cache.py:13, 24, 38, 46, 52).
  - Each unit of work opens and closes its own connection, so no connection is shared across threads.

**The one hard rule:** never call `MarketDataSource` methods from a worker thread. `GBMSimulator` state (`_prices`, `_reference`) has no lock and is mutated by `step()` on the loop. Only `set_tickers` / `add_ticker` touch it, and only on the loop, after the thread returns.

**Pure-read routes** (`GET /api/portfolio`, `/watchlist`, `/history`) go through the same `to_thread` path, **without** the lock. They use a deferred `BEGIN`, so cash and positions come from one consistent WAL snapshot (see Pitfall 6).

**Cancellation is not a risk here.** Uvicorn does not cancel the app task on client disconnect: `connection_lost` only sets `cycle.disconnected = True` and signals the message event (uvicorn `protocols/http/h11_impl.py:115-137`, read this session). So a commit can't be left without its post-commit `set_tickers`.

## Open Decision 7: Static serving. Recommendation: `app.frontend()` + `/api` catch-all, guarded by existence

**Verified in installed source** (`fastapi/applications.py:1318-1395`, `fastapi/routing.py:2055-2260`):

- The signature is `frontend(path, *, directory, fallback="auto", check_dir="auto")`.
- It builds `_FrontendStaticFiles(..., html=True, follow_symlink=False)`.
- Only `GET` and `HEAD` match fully.
- `fallback="auto"` serves `404.html` (status 404) if that file exists, else `index.html` for `Accept: text/html` navigations.

Official docs [CITED: https://fastapi.tiangolo.com/tutorial/frontend/]: *"FastAPI checks path operations first. The frontend files are checked only if no normal route matched, so your API won't be affected."* With `check_dir="auto"` outside `FASTAPI_ENV=development`, *"FastAPI raises an error when the app is created"* if the directory is missing.

**Experiment matrix** (FastAPI 0.168.1, `static/` holding `index.html` and `404.html`):

| Request | frontend, no catch-all | mount, no catch-all | frontend **+ catch-all** |
|---|---|---|---|
| `GET /` | 200 index.html | 200 index.html | 200 index.html |
| `GET /api/nope` (Accept html) | **404 text/html (404.html)** ✗ | **404 text/html** ✗ | 404 `{"detail":"Not Found"}` ✓ |
| `POST /api/nope` | 404 JSON | 405 JSON | 404 JSON |
| `GET /whatever` | 404 text/html | 404 text/html | 404 text/html (fine: not `/api`) |
| `GET /api/trade` (POST-only route) | 405 JSON | 404 HTML ✗ | 404 JSON (acceptable; see Pitfall 8) |

**Therefore:**

1. Register `/api/{path:path}` (all methods, `include_in_schema=False`) **after** every API router. It raises `HTTPException(404)`.
2. Call `app.frontend("/", directory=static_dir)` only when `(static_dir / "index.html").is_file()`. Otherwise log `"No frontend build at %s; serving the API only"` at INFO. This keeps pytest and API-only dev working (FOUND-05).
3. Static dir resolution: `FINALLY_STATIC_DIR` env var, else `<backend>/static`. That is `/app/static` in Docker (PLAN §11 "Copy frontend build output into a static/ directory"), else `<repo>/frontend/out` when it exists (local `npm run build`).
4. Accept `create_app(static_dir=...)` so a test can point it at a temp dir.

## Architecture Patterns

### System Architecture Diagram

```
HTTP client (browser / curl / Phase-3 chat executor calls services directly)
   │
   ▼
FastAPI app (1 uvicorn worker, 1 event loop)
   │  route match order: path operations → /api/{path:path} JSON 404 → app.frontend("/") (if build exists)
   │
   ├── api/portfolio.py ─┐   (async def; parse + validate via Pydantic; no SQL, no try/except)
   ├── api/watchlist.py ─┤
   ├── api/system.py ────┤   (/api/health, /api catch-all)
   │                     ▼
   │        services/portfolio.Portfolio  ── asyncio.Lock (mutations + snapshot recorder + cleanup)
   │          │ 1. read PriceCache on loop (fill price = round(price, 2); prices dict copy)
   │          │ 2. await asyncio.to_thread(unit_of_work, ...)
   │          │        └─ database.transaction()  BEGIN IMMEDIATE ─► trading / valuation / snapshots
   │          │           (pure Decimal functions + parameterized SQL) ─► COMMIT ─► returns result + priced set
   │          │ 3. await source.set_tickers(priced)   (on loop, after commit)
   │          ▼
   │     domain errors (TradeRejected, NotOnWatchlist, InvalidTickerError)
   │          └──► api/errors.py ──► {"detail": "<string>"} + status
   │
   ├── market/stream.py  GET /api/stream/prices ── reads PriceCache version ── shared serialized event (once per tick)
   │
   └── lifespan: init_db() → PriceCache → source.start(priced) → Portfolio → tasks:
          snapshot recorder (every 60 s, via Portfolio)   cleanup (at start, then hourly, via Portfolio)
          shutdown: cancel tasks → await them → source.stop()
SQLite finally.db (WAL)  ◄── FINALLY_DB_PATH | /app/db/finally.db | <repo>/db/finally.db
```

### Recommended Project Structure
```
backend/app/
├── main.py              # create_app(static_dir=None): handlers, routers, catch-all, frontend; lifespan
├── errors.py            # NEW TradeRejected(ValueError), NotOnWatchlist(LookupError)
├── api/                 # NEW HTTP layer only
│   ├── __init__.py      #   api_router (portfolio, watchlist, system); __all__
│   ├── deps.py          #   get_portfolio / get_price_cache / get_market_source from request.app.state
│   ├── errors.py        #   install_error_handlers(app)
│   ├── schemas.py       #   Ticker, Side, TradeRequest, WatchlistAddRequest
│   ├── portfolio.py     #   GET /api/portfolio, POST /trade, GET /history, POST /reset
│   ├── watchlist.py     #   GET/POST /api/watchlist, DELETE /api/watchlist/{ticker}
│   └── system.py        #   GET /api/health (moved from main.py) + api_not_found catch-all (registered last)
├── services/
│   ├── pricing.py       # exists: priced_tickers(), sync_priced_tickers() (make sync use to_thread)
│   ├── portfolio.py     # NEW Portfolio (lock, all mutations, reads, record_snapshot, cleanup_snapshots)
│   ├── trading.py       # NEW pure: quantities/cost (Decimal), apply_trade(conn, ...)
│   ├── valuation.py     # NEW pure: value_portfolio(cash, positions, prices) -> PortfolioView
│   └── snapshots.py     # NEW pure: keep_ids(rows, now), downsample_by_time(rows, limit); SQL wrappers
├── tasks/
│   └── periodic.py      # NEW run_periodic(fn, interval, *, run_immediately)
├── database/
│   ├── __init__.py      # + DB path env, transaction(), read_transaction(), seed_defaults(conn)
│   └── schema.sql       # unchanged
└── market/              # unchanged except FIX-02 (massive_source.py), FIX-03 (stream.py), FIX-04 (demo.py)
backend/tests/
├── conftest.py          # + autouse isolate_db fixture
├── api/                 # NEW route tests (status codes, shapes, errors, catch-all, static)
├── services/            # NEW trading, valuation, snapshots (pure) + portfolio service (concurrency)
├── tasks/               # NEW periodic runner resilience
└── test_runtime_deps.py # NEW FIX-04 subprocess test
```

### Pattern 1: Transaction helpers (FOUND-02)
**What:** an explicit transaction with `isolation_level=None`, so Python never issues its own implicit BEGIN. `BEGIN IMMEDIATE` takes the write lock **before** the first read. Keep `connect()` for existing callers.
```python
# backend/app/database/__init__.py  (source: local experiment, Python sqlite3 docs semantics)
@contextmanager
def transaction(db_path: Path | None = None, *, immediate: bool = True) -> Iterator[sqlite3.Connection]:
    """One explicit transaction. IMMEDIATE takes the write lock before the first read (PLAN.md §8)."""
    with closing(sqlite3.connect(db_path or DB_PATH, isolation_level=None, timeout=5.0)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
        try:
            yield conn
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        conn.execute("COMMIT")


def read_transaction(db_path: Path | None = None) -> AbstractContextManager[sqlite3.Connection]:
    """A deferred transaction: several SELECTs see one consistent WAL snapshot."""
    return transaction(db_path, immediate=False)
```
The `db_path or DB_PATH` expression must read the **module global at call time** (it already does in `connect()`, database/__init__.py:39), so the test monkeypatch keeps working in worker threads.

### Pattern 2: The `Portfolio` service, the only write path (FOUND-06)
```python
# backend/app/services/portfolio.py (sketch)
class Portfolio:
    """Every write to cash, positions, trades, watchlist, reset and snapshots (PLAN.md §7-8)."""

    def __init__(self, cache: PriceCache, source: MarketDataSource) -> None:
        self._cache = cache
        self._source = source
        self._lock = asyncio.Lock()  # build inside the lifespan: bound to the running loop

    async def trade(self, ticker: str, side: Side, quantity: Decimal) -> TradeResult:
        async with self._lock:
            entry = self._cache.get(ticker)
            if entry is None:
                raise TradeRejected(f"No price available for {ticker}")
            fill = Decimal(str(round(entry.price, 2)))          # PORT-05: what SSE showed
            prices = _display_prices(self._cache.get_all())     # for the post-trade snapshot
            result = await asyncio.to_thread(_trade_unit, ticker, side, quantity, fill, prices)
            await self._source.set_tickers(result.priced)        # after commit, on the loop
            return result
```
- `_trade_unit` = `with transaction() as conn:` → `trading.apply_trade(conn, ...)` → `snapshots.record_if_priced(conn, prices)` → `pricing.priced_tickers_in(conn)` → return.
- **Always** call `set_tickers` after every committed mutation (trade, watchlist add/remove, reset). It is idempotent, and the cost is a set difference. This removes the "five mutation paths, one forgotten" pitfall entirely.
- For the existing `sync_priced_tickers(source)`, change the body to `await source.set_tickers(await asyncio.to_thread(priced_tickers))`, so the startup and any other callers don't block either.
- Methods the Phase 3 chat executor will need: `trade`, `add_to_watchlist`, `remove_from_watchlist`, `get_portfolio`, `get_watchlist`. Each raises domain errors and never `HTTPException`.

### Pattern 3: Error handlers (FOUND-01)
Verified behavior on 0.168.1:
- FastAPI's `HTTPException` subclasses Starlette's, so one handler on `starlette.exceptions.HTTPException` also catches router 404/405.
- `@app.exception_handler(Exception)` returns the JSON 500. With httpx `ASGITransport`, tests must pass `raise_app_exceptions=False` to observe it.
```python
# backend/app/api/errors.py
def _flatten(exc: RequestValidationError) -> str:
    parts = []
    for err in exc.errors():
        field = ".".join(str(p) for p in err["loc"] if p not in ("body", "query", "path") and not isinstance(p, int))
        if err["type"] == "json_invalid":
            msg = "Request body is not valid JSON"
        elif err["type"] == "missing" and not field:
            msg = "Request body is required"
        else:
            msg = err["msg"].removeprefix("Value error, ")
        parts.append(f"{field}: {msg}" if field else msg)
    return "; ".join(parts)

def install_error_handlers(app: FastAPI) -> None:
    def detail(status: int, message: str, headers: Mapping[str, str] | None = None) -> JSONResponse:
        return JSONResponse(status_code=status, content={"detail": message}, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        return detail(422, _flatten(exc))

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return detail(exc.status_code, str(exc.detail), getattr(exc, "headers", None))  # keeps Allow on 405

    @app.exception_handler(InvalidTickerError)   # raised outside Pydantic (defensive)
    async def _ticker(_: Request, exc: InvalidTickerError) -> JSONResponse:
        return detail(422, str(exc))

    @app.exception_handler(TradeRejected)
    async def _rejected(_: Request, exc: TradeRejected) -> JSONResponse:
        return detail(400, str(exc))

    @app.exception_handler(NotOnWatchlist)
    async def _missing(_: Request, exc: NotOnWatchlist) -> JSONResponse:
        return detail(404, str(exc))

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.exception("Unhandled error")
        return detail(500, "Internal server error")
```
Observed raw Pydantic messages that the flattener cleans up: `"Value error, Invalid ticker: 'a1'"`, `"Input should be greater than 0"`, `"Input should be 'buy' or 'sell'"`, `"JSON decode error"` (type `json_invalid`), and `"Field required"` with `loc == ('body',)` for an empty body.

### Pattern 4: Request schemas shared with Phase 3 (PORT-06, WATCH-02)
```python
# backend/app/api/schemas.py
Ticker = Annotated[str, AfterValidator(normalize_ticker)]   # works for body AND path params (verified)
Side = Literal["buy", "sell"]

class TradeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: Ticker
    side: Side
    quantity: float = Field(gt=0, allow_inf_nan=False, strict=True)

    @field_validator("quantity")
    @classmethod
    def _four_decimals(cls, v: float) -> float:
        if Decimal(str(v)).as_tuple().exponent < -4:
            raise ValueError("Quantity can have at most 4 decimal places")
        return v
```
Verified this session:
- `strict=True` rejects `true` and `"10"`, and still accepts JSON `10`.
- `allow_inf_nan=False` rejects `NaN` and `Infinity`. Python's `json` **accepts** those literals, and Pydantic's default allows them.
- `1e-5`, `0.00001` and `1.23456` are rejected. `0.0001` and `12345678.1234` are accepted.
- `Decimal(str(1e-05))` gives `Decimal('0.00001')`.
- `"BUY"` is rejected by the `Literal`. Keep sides lowercase, per the PLAN contract.

**On `extra="forbid"`:** this is a judgment call. It makes typos visible, but a client sending extra keys gets a 422. Recommended for `TradeRequest`. Do not use it on `WatchlistAddRequest` unless consistent; either choice satisfies PLAN.

### Pattern 5: DB path configuration and test isolation (FOUND-04)
```python
# backend/app/database/__init__.py
def _resolve_db_path() -> Path:
    """FINALLY_DB_PATH if set; otherwise /app/db in Docker or the repo's db/ (PLAN.md §4)."""
    configured = os.environ.get("FINALLY_DB_PATH", "").strip()
    return Path(configured) if configured else _default_db_path()

DB_PATH: Path = _resolve_db_path()
```
```python
# backend/tests/conftest.py
@pytest.fixture(autouse=True)
def isolate_db(tmp_path, monkeypatch):
    """No test can reach the developer's db/finally.db, even one that forgets db_path."""
    monkeypatch.setattr(database, "DB_PATH", tmp_path / "finally.db")
```
Keep the existing `db_path` fixture, which also calls `init_db()`. Log the resolved path once in the lifespan: `log.info("Database: %s", database.DB_PATH)`. Forbid `from app.database import DB_PATH` in new code, because it binds the old value. Read `database.DB_PATH` instead.

### Pattern 6: Seeding in PLAN order, shared by init and reset (FIX-01, PORT-07)
```python
def seed_defaults(conn: sqlite3.Connection, now: str, user_id: str = DEFAULT_USER) -> None:
    """Cash and the default watchlist in PLAN.md order (§7). Used by init_db and reset."""
    conn.execute(
        "INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET cash_balance = excluded.cash_balance",
        (user_id, DEFAULT_CASH, now),
    )
    conn.executemany(
        "INSERT OR IGNORE INTO watchlist (user_id, ticker, added_at) VALUES (?, ?, ?)",
        [(user_id, t, now) for t in DEFAULT_WATCHLIST],
    )
# get_watchlist_tickers / watchlist reads: ORDER BY added_at, rowid
```
- The watchlist table has a composite primary key and is not `WITHOUT ROWID`, so `rowid` reflects insertion order.
- This also fixes same-second adds (for example, a chat reply that says "add X and Y").
- Add a test: on a fresh DB and after a reset, `get_watchlist_tickers() == list(DEFAULT_WATCHLIST)`.
- **Note:** the existing test `test_fresh_database_is_created_and_seeded` compares as a `set`. Tighten it to a list.

### Pattern 7: App factory, registration order and lifespan
```python
def create_app(static_dir: Path | None = None) -> FastAPI:
    app = FastAPI(title="FinAlly", lifespan=lifespan)
    install_error_handlers(app)
    app.include_router(stream_router)
    app.include_router(api_router)          # portfolio, watchlist, health
    app.include_router(api_not_found)       # /api/{path:path} → 404 JSON — after all API routes
    directory = static_dir or resolve_static_dir()
    if directory is not None and (directory / "index.html").is_file():
        app.frontend("/", directory=directory)
    else:
        log.info("No frontend build found; serving the API only")
    return app

app = create_app()
```
The lifespan order:

1. `configure_logging()` (see Pitfall 9).
2. `init_db()` inline. This runs before the server accepts requests, which is fine.
3. `PriceCache()` and `create_market_data_source`.
4. `await source.start(await asyncio.to_thread(priced_tickers))`.
5. `Portfolio(cache, source)`, then `app.state.*`.
6. Start the tasks:
   - `snapshot-recorder`: `run_periodic(portfolio.record_snapshot, SNAPSHOT_SECONDS, run_immediately=False)`
   - `snapshot-cleanup`: `run_periodic(portfolio.cleanup_snapshots, CLEANUP_SECONDS, run_immediately=True)`
7. `yield`.
8. Shutdown: cancel the tasks, `await asyncio.gather(*tasks, return_exceptions=True)`, then `await source.stop()`.

Make the intervals module constants, or `create_app` keyword arguments, so tests can shrink them.

```python
# backend/app/tasks/periodic.py
async def run_periodic(fn: Callable[[], Awaitable[object]], interval: float, *, run_immediately: bool) -> None:
    """Call fn every interval seconds. Errors are logged and the loop goes on; cancellation stops it."""
    if not run_immediately:
        await asyncio.sleep(interval)
    while True:
        try:
            await fn()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Periodic task %s failed", getattr(fn, "__qualname__", fn))
        await asyncio.sleep(interval)
```

### Pattern 8: SSE serialize-once, version-first (FIX-03)
```python
# backend/app/market/stream.py
_events: WeakKeyDictionary[PriceCache, tuple[int, str]] = WeakKeyDictionary()

def current_event(cache: PriceCache) -> tuple[int, str]:
    """The serialized full-state event for the cache's current version, built once per version."""
    memo = _events.get(cache)
    if memo is None or memo[0] != cache.version:
        version, prices = cache.snapshot()
        memo = (version, format_prices_event(prices))
        _events[cache] = memo
    return memo

# in price_events: compare cache.version (no copy) first; only on change:
#     sent_version, event = current_event(cache); yield event
```
- All generators run on one loop thread, so the memo needs no lock.
- Keep `price_events(cache, is_disconnected, poll_interval, keepalive)`'s signature. Existing tests call it (tests/market/test_stream.py:72, 85, 110).
- Test: monkeypatch `stream.format_prices_event` with a counter, run 5 generators over 3 cache updates, and assert the count equals the number of distinct versions, not ×5.

### Pattern 9: Massive status classification (FIX-02)
**Probe this session, with an invalid key** (`Authorization: Bearer invalid-key-for-probe-000`):
```
GET /v2/snapshot/locale/us/markets/stocks/tickers?tickers=AAPL
{"status":"ERROR","request_id":"6d0a9768...","error":"Unknown API Key"}   HTTP 401
GET /v2/aggs/grouped/locale/us/market/stocks/2026-12-11?adjusted=true
{"status":"ERROR","request_id":"b9fc5afd...","error":"Unknown API Key"}   HTTP 401
(no key)  {"status":"ERROR",...,"error":"API Key was not provided"}       HTTP 401
```
So CONCERNS.md's "invalid key might be read as 403 / no snapshot access" does **not** happen for an unknown key. The current code (massive_source.py:192-212) already sends 401 to `log.error`, but with one blended message for key and plan. The fix:

- **401 (any mode):** `log.error("Massive rejected MASSIVE_API_KEY (HTTP 401: %s); check the key", provider_error)`. This is an authentication error, with `max_backoff`.
- **403 in snapshot mode:** `log.warning("Massive plan has no snapshot access (HTTP 403: %s); switching to end-of-day prices", ...)`. This is a configuration and entitlement case. The behavior is unchanged.
- **403 in eod mode:** `log.error("Massive plan does not include end-of-day data (HTTP 403: %s); check the plan", ...)`.
- **429** stays as a rate-limit warning. **5xx and other statuses** stay as a transient warning.
- Get `provider_error` from `exc.response.json().get("error") or .get("message") or .get("status")`, guarded by `try/except ValueError`. The probed bodies never echo the key.
- Tests: use `caplog` with `httpx.MockTransport` returning `401` + `{"error": "Unknown API Key"}`. Assert an ERROR record mentioning `MASSIVE_API_KEY`, and no "rate limit" text. Also add a 429 test asserting no "API key" text.

### Pattern 10: Runtime-only server (FIX-04)
```python
# backend/tests/test_runtime_deps.py
def test_server_modules_import_without_rich(tmp_path):
    code = (
        "import sys, pkgutil, importlib; sys.modules['rich'] = None\n"   # any `import rich` now fails
        "import app\n"
        "for m in pkgutil.walk_packages(app.__path__, 'app.'):\n"
        "    if m.name != 'app.market.demo': importlib.import_module(m.name)\n"
        "import app.main; assert app.main.app is not None\n"
    )
    env = {**os.environ, "FINALLY_DB_PATH": str(tmp_path / "x.db")}
    subprocess.run([sys.executable, "-c", code], check=True, cwd=BACKEND_DIR, env=env)
```
In `demo.py`, wrap the `rich` imports in `try/except ImportError as exc: raise SystemExit("market-demo needs the dev dependencies: run `uv sync`") from exc`. `test_demo.py` keeps working, because `rich` is installed in dev.

### Anti-Patterns to Avoid
- **SQL in routers, or `source.remove_ticker()` in routers.** Every mutation goes through `Portfolio`. `remove_ticker` on a held ticker drops its price (simulator.py:147-149 calls `self.cache.remove(ticker)`).
- **Calling `MarketDataSource` methods from a worker thread.** The simulator state is unlocked.
- **Holding a `BEGIN IMMEDIATE` across an `await`.** The transaction lives entirely inside the thread function.
- **`with connect()` for a read-check-write.** This was the lost-update case proven in the experiment.
- **`app.frontend(...)` without the `/api` catch-all,** or unconditionally when the build is missing. The first leaks HTML 404s. The second raises `RuntimeError` at app creation (`check_dir="auto"`).
- **Float arithmetic in the trade path.** Use Decimal, then convert to `float` only for storage and JSON.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Ticker validation | New regex in routes | `normalize_ticker` via `Annotated[str, AfterValidator(...)]` | Already the single source of truth (tickers.py:6 `re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")`) |
| SPA file serving | Custom catch-all FileResponse route | `app.frontend()` | Handles HEAD, directory index, path traversal (`follow_symlink=False`, `normpath`), 404.html |
| Validation error plumbing | Manual `try/except` per route | Pydantic models + one `RequestValidationError` handler | Same rules for Phase 3 chat via `TradeRequest.model_validate` |
| Write serialization | Python-side cash checks outside a transaction | `BEGIN IMMEDIATE` + `asyncio.Lock` | Proven lost-update otherwise |
| Exact decimal math | `round()` sprinkled on floats | `decimal.Decimal` + `quantize` | Dust positions and false "insufficient cash" (Pitfall 4 of research) |
| Wire price formatting | Re-rounding in services | `PriceUpdate.to_dict()` / `round(entry.price, 2)` (models.py:37-46) | Fill, valuation and SSE must agree to the cent |

## Common Pitfalls

### Pitfall 1: The lost-update race with the legacy `connect()`
**What goes wrong:** two buys both pass the cash check. **Why:** in legacy mode, SELECT runs outside any transaction. **How to avoid:** `transaction()` (`BEGIN IMMEDIATE`) for every read-check-write. **Warning signs:** `with connect()` in services. Test it at two levels: (a) `asyncio.gather` of 20 `Portfolio.trade` buys where cash fits only k, asserting exactly k succeed, cash ≥ 0, and k trade rows exist; (b) a thread-level test of `transaction()` with the lock bypassed.

### Pitfall 2: The priced set drifts
**What goes wrong:** a held ticker loses its price after a watchlist removal, or a closed position keeps streaming. **How to avoid:** an unconditional post-commit `set_tickers(priced)` in every `Portfolio` mutation. Tests:
- Remove a held ticker: it is still in `cache` and the SSE stream.
- Sell all of an unwatched holding: it leaves the cache.
- Reset: `source.get_tickers() == set(DEFAULT_WATCHLIST)`.

### Pitfall 3: Float dust and the 4-dp rule
Store quantities as `float(Decimal.quantize(Decimal("0.0001")))` and money as `quantize(Decimal("0.01"), ROUND_HALF_UP)`. Read them back with `Decimal(str(value))`: the shortest-repr round-trip is exact for 2-dp and 4-dp values. Keep `avg_cost` at full Decimal precision when storing. Delete the position when `new_qty < Decimal("0.00005")`. Tests:
- `0.1 + 0.2` bought, then `0.3` sold: no position remains.
- Buying with exactly all cash succeeds.
- `1.23456` is rejected with 422.

### Pitfall 4: Fill price differs from the SSE price
Fill at `Decimal(str(round(entry.price, 2)))`, the same expression as `to_dict()`'s `round(self.price, 2)`. Value positions with the same rounded price, so header, snapshot and fill agree.

### Pitfall 5: Mixed-precision timestamps
`utc_now_iso()` writes seconds (`isoformat(timespec="seconds")`, database/__init__.py:33). `format_timestamp` writes milliseconds (models.py:55). Rules:
- Use only `utc_now_iso()` for DB columns.
- Order by `(timestamp, id)` / `(added_at, rowid)`.
- Do cleanup and downsampling slot math in epoch seconds via `datetime.fromisoformat(...)`, which accepts `Z` on 3.12 (verified on 3.12.12).

### Pitfall 6: Inconsistent reads
Two separate SELECTs outside a transaction can see cash after a trade but positions before it, because each statement gets its own WAL snapshot. Use `read_transaction()` (deferred `BEGIN`) for `GET /api/portfolio`, and read cash plus positions in one transaction.

### Pitfall 7: Background task dies silently
An exception in a bare `while True` task kills it with "Task exception was never retrieved". Use `run_periodic`, which catches per iteration. The snapshot recorder must handle unpriced holdings by skipping, not by raising `TypeError` on `None`.

### Pitfall 8: Catch-all side effects
`/api/{path:path}` matches every method. So a wrong method on a known path (`GET /api/portfolio/trade`) returns 404 JSON instead of 405 once the catch-all exists (verified). PLAN does not specify 405. Accept this, and assert 404 JSON in tests.

### Pitfall 9: App INFO logs are invisible under uvicorn
Uvicorn's `LOGGING_CONFIG` configures only the `uvicorn`, `uvicorn.error` and `uvicorn.access` loggers (uvicorn/config.py:83-114). The `app.*` loggers have no handler, so INFO lines are dropped. That includes the existing `"Market data source: ..."` and the new DB-path line. Only WARNING and above reach stderr, via Python's last-resort handler. Fix: an idempotent `configure_logging()` that adds one `StreamHandler` at INFO to the `"app"` logger when it has none. Leave `propagate=True`, so pytest's `caplog` (which hooks the root logger) still captures.

### Pitfall 10: Tests run on Python 3.14 locally, while the image is 3.12
`backend/.venv` links to Python 3.14.2. Run the phase gate on 3.12 too:

```
UV_PROJECT_ENVIRONMENT=.venv312 uv run --python 3.12 pytest
```

pyenv 3.12.12 is installed. In this sandbox, uv also needs `UV_CACHE_DIR=$TMPDIR/uv-cache`, because `~/.cache/uv` is not writable.

### Pitfall 11: Cross-site requests can reset the account (security)
Verified:
- Body endpoints are safe from cross-site "simple" requests. FastAPI only parses JSON for a JSON content type, so `text/plain` and form posts return 422.
- `POST /api/portfolio/reset` takes **no body**. A cross-site `<form method=post>` (Origin `https://evil.example`, `sec-fetch-site: cross-site`) returned **200** in the experiment. Any web page open in the user's browser could wipe the account while the app runs.

Mitigation: a dependency on mutating routes. If an `Origin` header is present and its host does not match the request `Host`, return 403 `{"detail": "Cross-origin request rejected"}`. Same-origin browser calls, curl and Playwright are unaffected. **This adds a 403 not listed in PLAN §8. Flag it for user confirmation (Assumption A3).**

## Code Examples

### Pure trade function (PORT-02..06)
```python
# backend/app/services/trading.py  (pattern; message strings match PLAN §8 chat example "Insufficient cash")
Q4 = Decimal("0.0001"); CENT = Decimal("0.01"); DUST = Decimal("0.00005")

def apply_trade(conn, ticker, side, quantity: Decimal, fill: Decimal, now: str, user_id=DEFAULT_USER) -> TradeResult:
    cash = Decimal(str(conn.execute("SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)).fetchone()[0]))
    row = conn.execute("SELECT quantity, avg_cost FROM positions WHERE user_id = ? AND ticker = ?",
                       (user_id, ticker)).fetchone()
    held = Decimal(str(row["quantity"])) if row else Decimal(0)
    amount = (quantity * fill).quantize(CENT, ROUND_HALF_UP)
    if side == "buy":
        if amount > cash:
            raise TradeRejected("Insufficient cash")
        new_qty = (held + quantity).quantize(Q4)
        old_avg = Decimal(str(row["avg_cost"])) if row else Decimal(0)
        new_avg = (held * old_avg + quantity * fill) / new_qty
        cash -= amount
    else:
        if quantity > held:
            raise TradeRejected("Insufficient shares")
        new_qty = (held - quantity).quantize(Q4)
        new_avg = Decimal(str(row["avg_cost"]))          # sells leave avg cost unchanged
        cash += amount
    # UPDATE cash; upsert position or DELETE when new_qty < DUST; INSERT trade (float(...) for REAL columns)
```

### Null-propagating valuation (PORT-01, SNAP-02)
```python
def value_portfolio(cash: float, positions: list[PositionRow], prices: Mapping[str, float]) -> PortfolioView:
    rows, total, pnl, complete = [], Decimal(str(cash)), Decimal(0), True
    for p in positions:                               # ORDER BY ticker for a stable layout
        price = prices.get(p.ticker)                  # already round(entry.price, 2)
        if price is None:
            complete = False
            rows.append(position_dict(p, None))       # current_price/market_value/pnl/pnl% = None
            continue
        ...                                           # market_value = qty*price, pnl = (price-avg)*qty, pct = (price-avg)/avg*100
    return PortfolioView(cash, total if complete else None, pnl if complete else None, rows)
```
Output rounding: money and percentages to 2 dp, quantity to 4 dp. Output `avg_cost` at 4 dp, so the browser's live P&L math stays within a cent (Assumption A2).

### Snapshot cleanup and downsampling (SNAP-03, SNAP-04): prototyped this session
```python
DAY = 86_400
TIERS = ((DAY, None), (7 * DAY, 600), (30 * DAY, 3600), (math.inf, DAY))  # (max age, slot seconds | keep all)

def keep_ids(rows: Sequence[tuple[int, float]], now: float) -> set[int]:
    """rows = (id, epoch seconds). The last row per UTC-aligned slot of its age tier, plus first and latest."""
    if not rows:
        return set()
    rows = sorted(rows, key=lambda r: (r[1], r[0]))
    keep = {rows[0][0], rows[-1][0]}
    last_in_slot: dict[tuple[int, int], int] = {}
    for row_id, ts in rows:
        slot = next(s for max_age, s in TIERS if now - ts < max_age)
        if slot is None:
            keep.add(row_id)
        else:
            last_in_slot[(slot, int(ts // slot))] = row_id   # ascending order: the last write wins
    return keep | set(last_in_slot.values())

def downsample_by_time(rows, limit: int = 500):
    """≤ limit rows nearest to evenly spaced target times; first and latest always included."""
    # if len(rows) <= limit: return rows; else bisect nearest row for t0 + (t1-t0)*k/(limit-1), dedupe by id
```
Prototype results on 20,000 random rows over 60 days:
- `keep_ids`: 1,707 rows kept. A second run returns the identical set (idempotent). First and latest are kept.
- `downsample_by_time`: 282 points (fewer than 500, because the thinned history has gaps, which PLAN allows). The first and latest are included, in ascending order.

Epoch floor division aligns slots to UTC, because the Unix epoch is UTC midnight. The cleanup transaction reads `id, recorded_at` and deletes the complement with `executemany("DELETE FROM portfolio_snapshots WHERE id = ?", ...)` inside one `BEGIN IMMEDIATE`.

### Route shape
```python
@router.delete("/{ticker}", status_code=204, response_class=Response)
async def remove_ticker(ticker: Ticker, portfolio: Portfolio = Depends(get_portfolio)) -> Response:
    await portfolio.remove_from_watchlist(ticker)    # NotOnWatchlist → 404
    return Response(status_code=204)                  # no body and no JSON content-type (verified)
```

## Verified In-Repo Values (quoted verbatim)

- `backend/app/database/__init__.py:13-15`: `DEFAULT_USER = "default"`, `DEFAULT_CASH = 10000.0`, `DEFAULT_WATCHLIST = ("AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX")` [VERIFIED: read this session]
- `backend/app/database/__init__.py:71`: `"SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, ticker"` (FIX-01 root cause) [VERIFIED]
- `backend/app/database/__init__.py:39`: `with closing(sqlite3.connect(db_path or DB_PATH)) as conn:` (legacy isolation) [VERIFIED]
- `backend/app/database/schema.sql:29`: `side        TEXT NOT NULL CHECK (side IN ('buy', 'sell')),`. `schema.sql:38`: `total_value REAL NOT NULL,` (so a null total must skip the insert) [VERIFIED]
- `backend/app/market/stream.py:16-18`: `POLL_SECONDS = 0.05`, `KEEPALIVE_SECONDS = 15.0`, `RETRY_MS = 2000` [VERIFIED]
- `backend/app/market/massive_source.py:193-201`: `if status == 403 and self._mode == "snapshot":` … `if status in (401, 403):` `log.error("Massive rejected the request (HTTP %s): check MASSIVE_API_KEY and plan", status)` [VERIFIED]
- `backend/app/market/tickers.py:6`: `_TICKER_RE = re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")` [VERIFIED]
- `backend/pyproject.toml`: `dependencies = ["fastapi>=0.115", "uvicorn[standard]>=0.32", "httpx>=0.27"]`. The dev group includes `"rich>=15.0.0"`. `market-demo = "app.market.demo:main"` [VERIFIED]

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `app.mount("/", StaticFiles(html=True))` registered last | `app.frontend("/", directory=...)` with low-priority matching | Present in locked FastAPI 0.168.1 (introduction version not verified) | Route order no longer matters, but the `/api` JSON-404 catch-all is still required |
| `@app.on_event("startup")` | `lifespan` context manager | Starlette 1.x (on_event removed) | Already used in `main.py` |
| Python sqlite3 `isolation_level` legacy mode | Explicit `BEGIN IMMEDIATE` with `isolation_level=None` (or 3.12's `autocommit=`) | 3.12 added `autocommit` | Use `isolation_level=None`. It behaves the same on 3.12 to 3.14 |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | A valid key on the free plan returns 403 (`NOT_AUTHORIZED`) on the snapshot endpoint | Pattern 9 | Low: that path is unchanged behavior, documented in `planning/archived/MASSIVE_API.md:34` as "unconfirmed for Massive" |
| A2 | Output `avg_cost` at 4 dp. Position order by ticker | Code Examples | Cosmetic. PLAN shows `190.00` and is silent on order |
| A3 | Rejecting cross-origin mutating requests with 403 is acceptable as security hardening | Pitfall 11 | Adds a status not in PLAN §8. Needs user OK, or treat reset-CSRF as an accepted risk |
| A4 | `extra="forbid"` on `TradeRequest` | Pattern 4 | A client sending extra keys would get a 422 |
| A5 | Error message wording ("No price available for X", "X is not on the watchlist", "Quantity can have at most 4 decimal places") | Patterns | Tests and frontend string-match. "Insufficient cash" is fixed by the PLAN example; the others are free to choose |

## Open Questions

1. **CSRF hardening for `POST /api/portfolio/reset`** (Pitfall 11). Recommendation: include the Origin-check dependency on all mutating routes and record it as a deviation. The alternative is to document it as an accepted risk for a localhost app.
2. **Watchlist size cap.** PLAN has none. An unbounded list grows simulator work and the SSE payload linearly. Recommendation: no cap in Phase 1 (single user, localhost), and revisit when Phase 3 adds AI watchlist changes (already capped at 10 per reply by CHAT-08).
3. **`PRAGMA user_version`.** Not required, because no schema change is planned. Recommendation: set `user_version = 1` in `init_db` now. It costs 3 lines and enables later migrations.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python (project venv) | all | ✓ | 3.14.2 (`backend/.venv`) | — |
| Python 3.12 (target) | phase-gate test run | ✓ | 3.12.12 (pyenv shim) | 3.13.2 (homebrew) |
| uv | sync/run | ✓ | 0.12.15 | needs `UV_CACHE_DIR=$TMPDIR/...` inside the sandbox |
| SQLite | persistence | ✓ | 3.50.4 | — |
| Baseline tests | regression | ✓ | 102 passed, ruff clean (run this session) | — |
| Docker / Node | not needed in Phase 1 | ✓ | 29.9.3 / 22.15.0 | — |

**Missing dependencies with no fallback:** none.

## Test Strategy (guidance; `nyquist_validation` is false)

Quick run: `cd backend && .venv/bin/python -m pytest -q`. Lint: `.venv/bin/ruff check app tests && .venv/bin/ruff format --check app tests`.

Must-have tests per success criterion:
1. **Trading:**
   - Route tests cover buy, sell, the avg-cost math and sell-to-zero deletion.
   - Each 400 and 422 case is covered, including `true`, `"10"`, `NaN`, `1e-5` and `BUY`.
   - Unknown `/api/x` (with `Accept: text/html`) returns JSON 404.
   - A forced 500 returns JSON (`raise_app_exceptions=False`).
2. **Watchlist:**
   - Add normalizes and validates, and a duplicate add is a no-op.
   - Delete returns 204 with an empty body, or 404 if absent.
   - The simulator prices a newly added ticker immediately.
   - A held ticker survives watchlist removal.
3. **Reset and history:**
   - Reset restores PLAN order and records exactly one snapshot.
   - History is ≤ 500 points and includes first and latest.
   - The recorder skips when a holding is unpriced.
   - `keep_ids` tiers and idempotence.
4. **Concurrency and responsiveness:**
   - `asyncio.gather` concurrency test, plus the thread-level test.
   - SSE still yields events while a unit of work is monkeypatched to `time.sleep(1.0)`. Use `read_stream` with timeout 3.
   - The serialize-once counter test.
5. **Runtime and config:**
   - The `rich`-blocked subprocess import.
   - Static `create_app(static_dir=tmp)` serves `/` while `/api/health` still wins.
   - `create_app()` with no build starts.
   - The autouse DB isolation fixture.
   - Massive 401 and 429 caplog tests.

## Security Domain

### Applicable ASVS Categories (Level 1)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (by design: PLAN, single user, no login) | Loopback-only publish (Phase 4) |
| V3 Session Management | no | — |
| V4 Access Control | partially | Origin check on mutating routes (Pitfall 11, pending A3) |
| V5 Input Validation | yes | Pydantic strict models, `normalize_ticker`, finite / >0 / ≤4-dp quantity, `Literal` side, parameterized SQL |
| V6 Cryptography | no | — |
| V7 Error Handling and Logging | yes | Generic 500 body without stack traces. Never log keys (Massive key stays in the header; the provider error text is logged, not the key) |
| V12 Files and Resources | yes | `app.frontend` (`follow_symlink=False`, normalized paths) |
| V13 API | yes | JSON-only errors, JSON content type required for bodies (verified) |

### Known Threat Patterns for FastAPI + SQLite

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| SQL injection via ticker | Tampering | Parameterized queries only. The ticker regex also restricts input |
| Double-spend race | Tampering | `BEGIN IMMEDIATE` + `asyncio.Lock` |
| CSRF reset/trade from another site | Tampering / DoS | JSON content type for body routes (verified). Origin check for body-less reset (A3) |
| Path traversal on static files | Info disclosure | `app.frontend` built-ins |
| Stack trace leakage | Info disclosure | Catch-all 500 handler returning `"Internal server error"` |
| Resource growth (unbounded watchlist) | DoS | Accepted for localhost (Open Question 2) |

## Sources

### Primary (HIGH confidence)
- Repo code read this session: `backend/app/main.py`, `database/__init__.py`, `database/schema.sql`, `services/pricing.py`, `market/{__init__,interface,cache,models,stream,tickers,factory,massive_source,simulator}.py`, `market/demo.py` (head), tests (`conftest.py`, `asgi.py`, `test_app.py`, `test_database.py`, `market/test_stream.py`, `market/test_massive.py`)
- Installed sources: `fastapi/applications.py:1318-1395`, `fastapi/routing.py:920-1010, 2020-2340` (frontend), `uvicorn/config.py:83-114` (logging), `uvicorn/protocols/http/h11_impl.py:115-137` (disconnect)
- Local experiments run this session (outputs quoted above): frontend/mount/catch-all matrix, Pydantic quantity edge cases, `AfterValidator` path/body ticker, 500 handler, SQLite timing and loop lag, BEGIN IMMEDIATE vs legacy concurrency, keep_ids/downsample prototype, CSRF content-type behavior
- Live probe: `api.massive.com` with an invalid key, returning 401 "Unknown API Key" (output quoted)

### Secondary (MEDIUM confidence)
- FastAPI docs, Frontend: https://fastapi.tiangolo.com/tutorial/frontend/
- Project research `.planning/research/{SUMMARY,ARCHITECTURE,PITFALLS}.md` and `.planning/codebase/CONCERNS.md` (claims re-verified above where used)

### Tertiary (LOW confidence)
- `planning/archived/MASSIVE_API.md:34`: free-plan 403 `NOT_AUTHORIZED` (Polygon-era, "unconfirmed for Massive")

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. All locked versions were read from the installed environment, and no new packages are needed.
- Architecture: HIGH. Both open decisions were resolved with experiments on the exact locked versions.
- Pitfalls: HIGH. The race, HTML-404, validation edge cases, logging and CSRF were each reproduced locally.

**Research date:** 2026-12-15
**Valid until:** 2027-01-15 (the stack is locked, and findings track the lockfile)
