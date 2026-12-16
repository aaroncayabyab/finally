<!-- GSD:project-start source:PROJECT.md -->

## Project

**FinAlly — AI Trading Workstation**

FinAlly (Finance Ally) is an AI-powered trading workstation that streams live market data, lets users trade a simulated $10,000 portfolio, and has an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It runs as a single Docker container on `localhost:8000` with no login. It is a portfolio piece: someone who clones the repo and runs it should be impressed by how it looks, how live it feels, and how clean the code is.

The full specification is `planning/PLAN.md`. This project builds **everything** in it, to a production-ready and visually polished standard.

**Core Value:** Telling the AI "buy 10 NVDA" and watching the trade execute, the position appear and the portfolio visuals update instantly, on top of a live, streaming, polished interface.

### Constraints

- **Tech stack:** FastAPI + uv (Python 3.12), SQLite, Next.js static export with TypeScript, Tailwind, Recharts, EventSource SSE, LiteLLM ≥ v1.101.0 → `gpt-6-luna` — fixed by PLAN.md
- **Deployment:** single container, single port (8000), single uvicorn worker — the price cache lives in process memory
- **Security:** always publish on `127.0.0.1` — there's no login, and anyone reaching the port can spend OpenAI credit
- **Contract:** API shapes, status codes, trade rules, snapshot rules and the mock-LLM table follow PLAN.md exactly — they are the shared contract between agents and the E2E tests
- **Without an OpenAI key:** the app runs fully apart from chat, which returns a clear 503

<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->

## Technology Stack

## Languages

- Python 3.12+ - All implemented code: `backend/app/` (FastAPI app, market data, database helpers, services) and `backend/tests/`. Declared via `requires-python = ">=3.12"` in `backend/pyproject.toml`. Tests run on 3.12 and 3.13 per `planning/MARKET_DATA_SUMMARY.md`.
- SQL (SQLite dialect) - Schema in `backend/app/database/schema.sql`.
- TypeScript / Node - Planned only (`frontend/`). Not present in the repository.

## Runtime

- CPython 3.12+ (no `.python-version` file in the repo)
- Single process, single worker. Uvicorn must run with `--workers 1` because the price cache and background data source live in process memory (`backend/app/main.py` docstring).
- ASGI server: uvicorn (`uvicorn[standard]`)
- `uv` (Astral). Project is a uv project rooted at `backend/`.
- Lockfile: present, `backend/uv.lock`
- Build backend: `hatchling` (`[build-system]` in `backend/pyproject.toml`), wheel packages `app`.

## Frameworks

- FastAPI 0.168.1 (locked) - HTTP API and SSE streaming. App object in `backend/app/main.py`; the SSE router is `backend/app/market/stream.py` (`GET /api/stream/prices`).
- Starlette 1.10.0 (locked, transitive via FastAPI) - `StreamingResponse` used for SSE.
- Uvicorn 0.57.0 (locked) - ASGI server, with `standard` extras.
- pytest 9.2.0 (locked) - Test runner. Config in `backend/pyproject.toml` (`[tool.pytest.ini_options]`, `asyncio_mode = "auto"`, `testpaths = ["tests"]`).
- pytest-asyncio (dev group, `>=0.24`) - Async test support.
- pytest-cov (dev group, `>=5`) - Coverage (96 % line coverage reported in `planning/MARKET_DATA_SUMMARY.md`).
- Test helpers: `backend/tests/asgi.py` (in-process driver for endless ASGI streams), `backend/tests/conftest.py` (per-test database fixture).
- Ruff 0.17.7 (locked, dev group `>=0.8`) - Lint and format. Config: `[tool.ruff]` in `backend/pyproject.toml`, `line-length = 100`, `target-version = "py312"`, rule sets `E, F, W, I, UP, B`.
- Hatchling - Build backend (see Package Manager).
- Rich 15.0.0 (locked, dev group only) - Terminal dashboard for `uv run market-demo` (`backend/app/market/demo.py`). Not a runtime dependency of the server.

## Key Dependencies

- `fastapi>=0.115` - Web framework and routing; resolved 0.168.1.
- `uvicorn[standard]>=0.32` - Serves the app; resolved 0.57.0.
- `httpx>=0.27` - Async HTTP client used by the Massive REST poller in `backend/app/market/massive_source.py` (resolved 0.29.0). Also supports `httpx.MockTransport` in tests.
- `sqlite3` (Python standard library) - Database access in `backend/app/database/__init__.py` via `connect()`, `init_db()`, and the read helpers. No ORM.
- Standard library only for the simulator (`backend/app/market/simulator.py`): `math`, `random`, `hashlib`, `statistics`, `asyncio`, `threading`.
- `pydantic` 2.14.4 (locked, transitive via FastAPI) - Not imported directly by application code as far as the scan shows.
- LiteLLM (`>=1.101.0` required by the plan) and the OpenAI client for chat. No import or dependency exists in `backend/`.

## Configuration

- Runtime configuration is read from environment variables. Only these are read by code:
- Declared in the template `.env.example` but not yet read by code: `OPENAI_API_KEY`, `LLM_MOCK` (chat not built).
- A `.env` file exists in the project root (gitignored by the `.env` rule in `.gitignore`). Its contents are not documented here.
- Template: `.env.example` (committed). Copy to `.env` for local use.
- No settings module or config library (no pydantic-settings, no dotenv loader). Variables are read directly from `os.environ`.
- `backend/app/database/__init__.py` resolves `DB_PATH` to `/app/db/finally.db` when that directory exists (Docker), otherwise `<repo>/db/finally.db`. File name: `finally.db`. The top-level `db/` directory holds only `.gitkeep`.
- `backend/pyproject.toml` - project metadata, dependencies, script entry `market-demo = "app.market.demo:main"`, pytest and ruff config.
- `backend/uv.lock` - pinned dependency graph.
- Dockerfile, docker-compose.yml, and start/stop scripts described in `planning/PLAN.md` §11 are not present in the repository.

## Platform Requirements

- Python 3.12 or newer
- `uv` for dependency management: `cd backend && uv sync`
- Optional: a terminal with enough width for `uv run market-demo`
- No Node.js toolchain is required yet (no frontend exists)
- Target per plan: a single Docker container (Node build stage, then Python 3.12 slim) serving FastAPI on port 8000 with a single uvicorn worker, SQLite in the `finally-data` volume mounted at `/app/db`. Planned only: no Dockerfile exists yet.

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

## Naming Patterns

- Lowercase snake_case modules: `backend/app/market/massive_source.py`, `backend/app/market/stream.py`, `backend/app/services/pricing.py`
- Package `__init__.py` files re-export the public API with `__all__`: `backend/app/market/__init__.py`
- Tests mirror source modules by name: `backend/tests/market/test_simulator.py` covers `app/market/simulator.py`. Test files use `test_<topic>.py`, and cross-cutting names are used when a file spans two modules (`test_models_cache_tickers.py`)
- SQL schema lives beside the Python that loads it: `backend/app/database/schema.sql`, read via `Path(__file__).with_name("schema.sql")` in `backend/app/database/__init__.py`
- snake_case, verb-first: `create_market_data_source`, `normalize_ticker`, `parse_snapshot`, `pick_price`, `init_db`, `sync_priced_tickers`
- Private helpers are prefixed with a single underscore: `_poll_snapshot`, `_refresh_eod`, `_http`, `_write_eod`, `_default_db_path`, `_log_returns` (tests)
- Async methods use `async def` directly; there is no `*_async` suffix (`start`, `stop`, `add_ticker`, `remove_ticker`)
- Boolean-ish getters: `is_running` (property), `get_tickers()`, `get_all()`, `get_price()`
- snake_case; module-level constants are UPPER_SNAKE_CASE: `TRADING_SECONDS_PER_YEAR`, `DEMO_TIME_SCALE`, `POLL_SECONDS`, `KEEPALIVE_SECONDS`, `DEFAULT_WATCHLIST`, `DB_PATH`, `MAX_LOOKBACK_DAYS` (`backend/app/market/stream.py`, `backend/app/market/simulator.py`, `backend/app/database/__init__.py`, `backend/app/market/massive_source.py`)
- Logger is always the module-level `log` (not `logger`): `log = logging.getLogger(__name__)` in `backend/app/market/simulator.py`, `backend/app/market/factory.py`, `backend/app/market/massive_source.py`
- PascalCase: `PriceCache`, `PriceUpdate`, `MarketDataSource`, `GBMSimulator`, `SimulatorDataSource`, `MassiveDataSource`, `TickerParams`, `InvalidTickerError`
- Value objects are frozen, slotted dataclasses: `@dataclass(frozen=True, slots=True)` in `backend/app/market/models.py` and `backend/app/market/seeds.py`
- Type aliases use `Literal`: `Direction = Literal["up", "down", "flat"]` (`backend/app/market/models.py`), `Mode` in `massive_source.py`
- Exception classes end in `Error`: `InvalidTickerError(ValueError)` in `backend/app/market/tickers.py`

## Code Style

- No formatter config is committed (no `.prettierrc`, no `[tool.black]`). Ruff is the only formatter/linter declared, so write code in ruff-format style (double quotes, trailing commas in multi-line literals, 4-space indent)
- Line length: 100 (`[tool.ruff] line-length = 100` in `backend/pyproject.toml`)
- Target version: `py312` (`target-version = "py312"`)
- Ruff, configured in `backend/pyproject.toml` under `[tool.ruff.lint]`: `select = ["E", "F", "W", "I", "UP", "B"]`
- `I` (isort) is active, so imports are grouped stdlib / third-party / first-party (`app`) with blank lines between groups. Example from `backend/app/market/massive_source.py`:
- `UP` (pyupgrade) is active: use modern syntax. `X | None` instead of `Optional[X]`, `collections.abc` for `Iterable`/`Callable`, `datetime.UTC` instead of `timezone.utc` (`backend/app/market/models.py`)
- No ruff run is enforced in CI (`.github/workflows/` only contains Claude review workflows). Run `ruff check` and `ruff format` locally before committing
- `from __future__` is not used. Python 3.12 syntax is assumed
- `itertools.pairwise` and `statistics` appear in tests
- `dataclass(slots=True)` and `frozen=True` are the norm for data records

## Import Organization

- `backend/app/market/__init__.py` is the public surface of the market package. Other code imports `from app.market import PriceCache, MarketDataSource, create_market_data_source, normalize_ticker` rather than reaching into submodules
- Heavy or optional backends are imported lazily inside the factory to keep startup cheap and avoid importing `httpx` paths unnecessarily: `from .massive_source import MassiveDataSource` inside `create_market_data_source` (`backend/app/market/factory.py`)
- Tests import submodules directly when they need private-ish helpers (`from app.market.massive_source import parse_snapshot`) and `from app.market.seeds import SEED_PRICES, TickerParams, params_for`

## Error Handling

- Domain errors are small `ValueError` subclasses; the API layer maps them to HTTP codes (per the plan, `InvalidTickerError` becomes 422). Example: `backend/app/market/tickers.py`
- Background loops never let exceptions escape. `MassiveDataSource._poll_once` catches, classifies and returns the next delay:
- Cancellation is handled explicitly in `stop()`: cancel the task, `await` it, swallow `asyncio.CancelledError`, then close the HTTP client (`backend/app/market/massive_source.py`)
- Parsers are defensive and return `None` or skip rows rather than raising for missing data. `pick_price` falls back through `lastTrade.p`, `min.c`, `day.c`, `prevDay.c` and treats `0` as missing (`backend/app/market/massive_source.py`). `parse_snapshot` skips items with no usable price
- Database access uses a context manager that commits on success and rolls back on error, then closes the connection. Always use it:
- Quantities and money are `float` in the code so far; the plan requires 4-decimal quantities, handled at the API layer

## Logging

- `log.info`: one-time startup choices (`"Market data source: Massive REST API"`) in `backend/app/market/factory.py`
- `log.warning`: recoverable external failures (`"Massive poll failed (%s): %s"`, rate limits, unexpected HTTP status)
- `log.error`: configuration problems the user must fix (bad API key or plan)
- `log.exception`: unexpected errors, with traceback
- Use `%s`-style lazy formatting, not f-strings, in log calls

## Comments

- Module docstring on every file, starting with the path as a comment on line 1 in many files: `# backend/app/market/cache.py` followed by a one-line docstring. Keep this pattern for new files
- Comments explain *why*, especially for domain numbers and rate limits: the `DEMO_TIME_SCALE` block in `backend/app/market/simulator.py` explains the 10x factor; the Massive backoff comments explain the 5 calls/min limit
- Cross-reference the plan by section when a rule comes from it: `(PLAN.md §6)` in `backend/app/market/models.py`, `"""... (PLAN.md §7)."""` in `backend/app/database/__init__.py`
- Inline `# comment` after code for short clarifications, two spaces before `#`
- Triple-double-quoted, one-line summary when possible, longer body after a blank line. Imperative or noun-phrase summaries: `"""Cancel the background task, wait for it and release resources. Safe to call twice."""`
- Abstract methods document the contract (`backend/app/market/interface.py`), including behavior differences between implementations ("Simulator: ... Massive: the price stays None until...")
- No Sphinx or Google-style parameter sections; Args/Returns blocks are not used. Describe parameters in prose
- Section dividers inside long files use `# --- name ---` lines (`# --- interface ---`, `# --- polling loop ---`, `# --- ticker set ---`). Keep this style

## Function Design

- Keyword arguments with defaults for tunables, so tests can shrink timing: `poll_interval`, `update_interval`, `error_retry`, `max_backoff`, `time_scale`, `event_probability`
- Dependency injection for I/O: `transport: httpx.AsyncBaseTransport | None` (tests pass `httpx.MockTransport`), `today: Callable[[], date] | None` (tests pass a fixed date), `db_path: Path | None` on every database helper, `is_disconnected` callable in `price_events`
- Pass `Path | None` and fall back to module default: `db_path or DB_PATH`
- Explicit return type annotations on all public functions and methods
- Return copies, not internal state: `get_tickers()` returns `set(self._tickers)`, `get_all()` returns `dict(self._prices)`
- Return `None` for "no data" instead of raising (`get_price`, `pick_price`)

## Module Design

- Public names are declared in `__all__` in package `__init__.py` files
- Single-underscore names are private to the module. Do not import them from other packages
- The `PriceCache` is the only shared mutable structure and is guarded by `threading.Lock` (`backend/app/market/cache.py`). Every read and write goes through the lock, and reads return copies
- The cache's `version` counter increments on every write so SSE readers can skip unchanged state
- Background work is an `asyncio.Task` stored in `self._task`; `is_running` is `self._task is not None and not self._task.done()`
- The design assumes one process and one event loop. Do not add workers

## Patterns to Follow for New Code

- New data sources: subclass `MarketDataSource`, implement the six abstract methods, and add a contract test entry in `backend/tests/market/test_contract.py`
- New data records: `@dataclass(frozen=True, slots=True)` with a `to_dict()` returning the wire format, timestamps formatted by `format_timestamp`
- New database access: use `connect()` as a context manager, parameterized SQL, and a `user_id: str = DEFAULT_USER` keyword argument
- New HTTP calls: use a shared `httpx.AsyncClient` created lazily and closed in `stop()`; put the API key in a header, never in the URL

<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

## Implementation Status

- **Built:** FastAPI app and lifespan (`backend/app/main.py`), SQLite schema and init (`backend/app/database/`), market data package (`backend/app/market/`), the SSE price stream, and the `GET /api/health` endpoint.
- **Not built (planned):** portfolio, trade, watchlist, and chat routes; portfolio snapshot recording and cleanup; LLM integration; the Next.js frontend (`frontend/` does not exist); `scripts/`; `Dockerfile`; `docker-compose.yml`; the Playwright suite in `test/`.
- **Present but unused by any route yet:** `sync_priced_tickers()` in `backend/app/services/pricing.py`, and the `get_price_cache()` / `get_market_source()` dependency helpers in `backend/app/main.py`. They are ready for the planned trade and watchlist routes.

## Pattern Overview

- One process, one event loop. The price cache and market background task live in process memory, so uvicorn must run with a single worker (`backend/app/main.py` docstring; PLAN.md §6).
- Strategy pattern for market data: an abstract `MarketDataSource` (`backend/app/market/interface.py`) with two implementations, `SimulatorDataSource` (`backend/app/market/simulator.py`) and `MassiveDataSource` (`backend/app/market/massive_source.py`). The choice is made at startup by `create_market_data_source()` (`backend/app/market/factory.py`) from `MASSIVE_API_KEY`.
- Single writer, many readers: one producer task writes to `PriceCache` (`backend/app/market/cache.py`); SSE generators read snapshots from it.
- Version-driven push: the SSE generator compares the cache version and emits a full-state event only when the version changes, so each tick produces one event (`backend/app/market/stream.py`).
- Database access is plain `sqlite3` with no ORM. Each call opens a connection through the `connect()` context manager, which commits on success and rolls back on error (`backend/app/database/__init__.py`).
- Single user, hardcoded: every table has `user_id` defaulting to `"default"` (`backend/app/database/schema.sql`).

## Layers

- Purpose: create the database, cache, and market source; hold them on `app.state`; start and stop the background task.
- Location: `backend/app/main.py`
- Contains: `lifespan` context manager, `app = FastAPI(...)`, router inclusion, `/api/health`, dependency helpers.
- Depends on: `app.database`, `app.market`, `app.market.stream`, `app.services.pricing`
- Used by: uvicorn (`app.main:app`) and the test client (`backend/tests/asgi.py`, `backend/tests/test_app.py`)
- Purpose: expose market data over HTTP.
- Location: `backend/app/market/stream.py` (the only router so far; mounted via `app.include_router`). Health is defined inline in `backend/app/main.py`.
- Contains: `GET /api/stream/prices` (`stream_prices`), SSE event formatting (`format_prices_event`), and the `price_events` async generator.
- Depends on: `PriceCache` and `PriceUpdate`.
- Used by: the browser `EventSource` once the frontend exists.
- Purpose: compute the set of tickers that must be priced from database state.
- Location: `backend/app/services/pricing.py`
- Contains: `priced_tickers()` (watchlist union open positions) and `sync_priced_tickers(source)`.
- Depends on: `app.database` (`get_watchlist_tickers`, `get_position_tickers`) and `app.market.MarketDataSource`.
- Used by: `backend/app/main.py` at startup. `sync_priced_tickers` is intended for watchlist removal, sells that close a position, and reset.
- Purpose: produce prices for a ticker set and store the latest value per ticker.
- Location: `backend/app/market/`
- Contains:
- Depends on: `httpx` (Massive only), `asyncio`, `random`, `math`.
- Used by: `app.main` (lifespan) and `app.market.stream`.
- Purpose: schema creation, seeding, and small read helpers.
- Location: `backend/app/database/` (`__init__.py`, `schema.sql`)
- Contains: `init_db()` (idempotent `executescript` of `schema.sql`, plus seeding on first run), `connect()`, `utc_now_iso()`, `get_watchlist_tickers()`, `get_position_tickers()`, and the constants `DEFAULT_USER`, `DEFAULT_CASH`, `DEFAULT_WATCHLIST`.
- Depends on: stdlib `sqlite3`.
- Used by: `app.main` (startup) and `app.services.pricing`.

## Data Flow

### Startup

### Price Tick to Browser (Primary Path)

### Ticker Set Changes (Planned Routes)

- Durable state (cash, positions, watchlist, trades, snapshots, chat) lives in SQLite.
- Live prices and their previous values live only in `PriceCache`. Simulator prices restart from seeds on process restart. Position data persists, so unrealized P&L can jump after a restart (PLAN.md §6).
- Simulator state (`GBMSimulator._prices`, `_reference`, `_last_seen`) is kept in memory in `backend/app/market/simulator.py`.

## Key Abstractions

- Purpose: one contract for all price sources, so downstream code does not depend on where prices come from.
- Examples: `backend/app/market/interface.py`, `backend/app/market/simulator.py` (`SimulatorDataSource`), `backend/app/market/massive_source.py` (`MassiveDataSource`)
- Pattern: template-style base class. Subclasses implement `start`, `stop`, `add_ticker`, `remove_ticker`, `get_tickers`. `set_tickers` is shared. `is_running` is shared, based on `self._task`.
- Purpose: thread-safe latest-price store and change counter.
- Examples: `backend/app/market/cache.py`
- Pattern: a `threading.Lock` around a dict and a version integer. Readers use `snapshot()` (version and copy together). Note that the lock is a `threading.Lock`, although the code runs on one asyncio loop; the lock is held only briefly.
- Purpose: immutable price record, and the single place the SSE wire format is defined.
- Examples: `backend/app/market/models.py`
- Pattern: frozen, slotted dataclass. `direction` compares unrounded prices. `change_percent` implements `(price - reference) / reference * 100`.
- Purpose: deterministic-friendly price math with no I/O and no clock, separated from the async wrapper.
- Examples: `backend/app/market/simulator.py`, with seeds in `backend/app/market/seeds.py`
- Pattern: functional core and imperative shell. `SimulatorDataSource` owns the asyncio task and calls `GBMSimulator.step()` on an interval. `DEMO_TIME_SCALE = 10.0` speeds up market time for visible sparkline movement.
- Purpose: consistent commit and rollback for SQLite.
- Examples: `backend/app/database/__init__.py`
- Pattern: `closing(sqlite3.connect(...))` wrapped in `with conn:`. Callers use it as a context manager; `sqlite3.Row` is the row factory.

## Entry Points

- Location: `backend/app/main.py` (`app`)
- Triggers: `uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1` (documented in the module docstring)
- Responsibilities: lifespan startup and shutdown, route registration, and `/api/health`.
- Location: `backend/app/market/demo.py` (`main`), exposed as the `market-demo` script in `backend/pyproject.toml`
- Triggers: `uv run market-demo`
- Responsibilities: a live terminal view of the price source with sparklines and event detection. It builds its own `PriceCache` and source via `make_source`.
- Location: `backend/app/market/__main__.py`
- Triggers: `uv run python -m app.market [seconds]`
- Responsibilities: prints prices for five fixed tickers from the active source.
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

### Route modules placed next to streaming code

### Direct database calls without a service layer

## Error Handling

- Market sources catch and log poll failures. Massive backs off using status-based delays (`_delay_after_status`, `_base_retry` in `backend/app/market/massive_source.py`).
- `connect()` rolls back the transaction on exception and re-raises.
- `InvalidTickerError` (`backend/app/market/tickers.py`) signals malformed tickers. The planned API layer must map it to 422 (PLAN.md §8).
- `stop()` is idempotent on both sources (interface contract, `backend/app/market/interface.py`).
- The planned global error format (`{"detail": "..."}`, with the FastAPI validation handler overridden) is not yet implemented.

## Cross-Cutting Concerns

<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
