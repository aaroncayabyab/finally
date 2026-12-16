---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# Codebase Structure

**Analysis Date:** 2026-12-14

## Directory Layout

```
finally/                          # repo root
├── backend/                      # FastAPI uv project (implemented)
│   ├── app/                      # Application package
│   │   ├── main.py               # ASGI app, lifespan, /api/health
│   │   ├── database/             # SQLite schema, init, seed, helpers
│   │   ├── market/               # Market data: sources, cache, SSE stream, tools
│   │   └── services/             # Cross-module glue (ticker set)
│   ├── tests/                    # pytest suite (mirrors app/)
│   │   └── market/               # Market data tests
│   ├── pyproject.toml            # uv project, dependencies, ruff/pytest config
│   └── uv.lock                   # Locked Python dependencies
├── planning/                     # Shared agent docs (PLAN.md is the contract)
│   ├── PLAN.md
│   ├── MARKET_DATA_SUMMARY.md
│   └── archived/                 # Superseded market data design docs
├── db/                           # Runtime SQLite location outside Docker (.gitkeep only)
├── .planning/                    # GSD workflow state and generated codebase maps
│   ├── codebase/                 # These analysis documents
│   └── research/                 # Research notes
├── .claude/                      # Claude Code and GSD tooling (agents, commands, gsd-core)
├── .claude-plugin/               # Plugin marketplace manifest
├── .github/workflows/            # CI workflows
├── independent-reviewer/         # Claude plugin (hooks only)
├── CLAUDE.md                     # Project instructions for agents
├── README.md                     # Project overview and quick start
├── .env.example                  # Committed env template (copied to .env by start scripts)
├── .env                          # Local secrets, gitignored (not read by these docs)
└── .gitignore
```

Planned but not present: `frontend/`, `scripts/`, `test/`, `Dockerfile`, `docker-compose.yml`, `deploy/`, and `backend/app/api/` or similar for routes (see Where to Add New Code).

## Directory Purposes

**`backend/app/`:**
- Purpose: the Python application package. `__init__.py` is empty.
- Contains: `main.py` plus the subpackages below.
- Key files: `backend/app/main.py`

**`backend/app/database/`:**
- Purpose: schema definition, startup initialization and seeding, and query helpers.
- Contains: Python module and raw SQL.
- Key files: `backend/app/database/__init__.py` (`init_db`, `connect`, `get_watchlist_tickers`, `get_position_tickers`), `backend/app/database/schema.sql` (all six PLAN.md tables; only `users_profile`, `watchlist`, `positions`, `trades`, `portfolio_snapshots`, `chat_messages` are defined, plus one index)

**`backend/app/market/`:**
- Purpose: everything about prices: sources, cache, models, SSE, seeds, and dev tools.
- Contains: 13 modules, listed in the file table below.
- Key files: `backend/app/market/interface.py`, `backend/app/market/factory.py`, `backend/app/market/stream.py`, `backend/app/market/cache.py`

**`backend/app/services/`:**
- Purpose: logic that combines database state and market data.
- Contains: `pricing.py` only.
- Key files: `backend/app/services/pricing.py`

**`backend/tests/`:**
- Purpose: pytest suite. `conftest.py` provides the `db_path` fixture, which monkeypatches `app.database.DB_PATH` to a temp file.
- Contains: `test_app.py`, `test_database.py`, `asgi.py` (test client helper), and `market/`.
- Key files: `backend/tests/conftest.py`, `backend/tests/market/test_contract.py` (checks both sources against the interface)

**`backend/tests/market/`:**
- Purpose: market data tests.
- Contains: `test_contract.py`, `test_simulator.py`, `test_massive.py`, `test_stream.py`, `test_demo.py`, `test_models_cache_tickers.py`.

**`planning/`:**
- Purpose: project-wide documentation shared by agents. `PLAN.md` is the full specification.
- Contains: `PLAN.md`, `MARKET_DATA_SUMMARY.md` (status of the completed market data work), `archived/` (old design notes: `MARKET_DATA_DESIGN.md`, `MARKET_DATA_REVIEW.md`, `MARKET_INTERFACE.md`, `MARKET_SIMULATOR.md`, `MASSIVE_API.md`, `REVIEW.md`).

**`db/`:**
- Purpose: runtime database location when the backend runs outside Docker. Holds only `.gitkeep`; `finally.db` is gitignored.
- Generated: Yes (at runtime)
- Committed: Only `.gitkeep`

**`.planning/`:**
- Purpose: GSD workflow state, separate from the agent docs in `planning/`.
- Contains: `codebase/` (analysis documents) and `research/`.
- Committed: Managed by the orchestrator.

**`.claude/`, `.claude-plugin/`, `independent-reviewer/`:**
- Purpose: tooling for agents (GSD agents, commands, runtime, plugin manifests). Not part of the application.

## Key File Locations

**Entry Points:**
- `backend/app/main.py`: ASGI app, lifespan, health route
- `backend/app/market/demo.py`: `market-demo` terminal dashboard (`[project.scripts]` in `backend/pyproject.toml`)
- `backend/app/market/__main__.py`: `python -m app.market` smoke run

**Configuration:**
- `backend/pyproject.toml`: dependencies, pytest (`asyncio_mode = "auto"`), ruff (line length 100, rules E, F, W, I, UP, B)
- `backend/uv.lock`: locked dependencies
- `.env.example`: `OPENAI_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`
- `.gitignore`: ignores `.env` and `db/finally.db`

**Core Logic:**
- `backend/app/market/interface.py`: `MarketDataSource` contract
- `backend/app/market/simulator.py`: GBM simulator and `SimulatorDataSource`
- `backend/app/market/massive_source.py`: Massive REST poller
- `backend/app/market/cache.py`: `PriceCache`
- `backend/app/market/models.py`: `PriceUpdate` and timestamp formatting
- `backend/app/market/stream.py`: SSE endpoint
- `backend/app/market/seeds.py`: seed prices, GBM parameters, sectors
- `backend/app/market/tickers.py`: ticker normalization (1-5 letters, optional `.` class suffix)
- `backend/app/database/__init__.py`: connection and transaction helper, init, seeding
- `backend/app/database/schema.sql`: table definitions
- `backend/app/services/pricing.py`: priced ticker set

**Testing:**
- `backend/tests/conftest.py`: shared fixtures
- `backend/tests/market/`: market data tests
- `backend/tests/test_app.py`, `backend/tests/test_database.py`: app and database tests

**Documentation:**
- `planning/PLAN.md`: full specification
- `planning/MARKET_DATA_SUMMARY.md`: current status of market data
- `README.md`: overview and quick start

## Module Inventory (backend/app/market/)

| File | Role |
|------|------|
| `__init__.py` | Public exports: `PriceCache`, `MarketDataSource`, `PriceUpdate`, `create_market_data_source`, `normalize_ticker`, `InvalidTickerError` |
| `interface.py` | Abstract `MarketDataSource` |
| `factory.py` | Choose the source from `MASSIVE_API_KEY` |
| `simulator.py` | `GBMSimulator` and `SimulatorDataSource` |
| `massive_source.py` | `MassiveDataSource` and parsing helpers |
| `seeds.py` | Seed prices and per-ticker parameters |
| `cache.py` | `PriceCache` |
| `models.py` | `PriceUpdate`, `format_timestamp` |
| `stream.py` | `GET /api/stream/prices` |
| `tickers.py` | `normalize_ticker`, `InvalidTickerError` |
| `demo.py` | Terminal dashboard (`market-demo`) |
| `__main__.py` | `python -m app.market` |

## Naming Conventions

**Files:**
- Python modules: `snake_case.py` (e.g., `massive_source.py`, `cache.py`)
- Test files: `test_<subject>.py` under `backend/tests/`, mirroring the app module where possible (e.g., `test_simulator.py`, `test_massive.py`)
- Documentation: `UPPERCASE.md` in `planning/` and `.planning/codebase/`
- SQL: `schema.sql` (single file)

**Directories:**
- Python packages: lowercase, single word (`database`, `market`, `services`)
- Test directories: mirror the package (`tests/market/` for `app/market/`)

**Code identifiers:**
- Abstract base: `MarketDataSource`; concrete sources end in `DataSource` (`SimulatorDataSource`, `MassiveDataSource`)
- Module-level constants: `UPPER_SNAKE_CASE` (`DEFAULT_USER`, `DEFAULT_WATCHLIST`, `POLL_SECONDS`)
- Module loggers: `log = logging.getLogger(__name__)`
- Private helpers: leading underscore (`_default_db_path`, `_run`, `_write`)

## Where to Add New Code

**New HTTP route group (portfolio, watchlist, chat):**
- Implementation: a new module in a dedicated package, for example `backend/app/api/portfolio.py`, `backend/app/api/watchlist.py`, `backend/app/api/chat.py`. Neither `backend/app/api/` nor these files exist yet.
- Register: `app.include_router(...)` in `backend/app/main.py`, as `stream_router` is registered now.
- Dependencies: `Depends(get_price_cache)` and `Depends(get_market_source)` from `backend/app/main.py`.
- Tests: `backend/tests/test_<area>.py` (for example `backend/tests/test_api_portfolio.py`), using the `backend/tests/asgi.py` helper.

**Trade or watchlist business logic:**
- Implementation: `backend/app/services/` (for example `backend/app/services/portfolio.py`). After each commit, call `sync_priced_tickers` from `backend/app/services/pricing.py`.
- Database access: add helpers to `backend/app/database/__init__.py`, or accept an open connection so the trade runs in one transaction.
- Tests: `backend/tests/test_<service>.py`

**Schema changes:**
- Implementation: edit `backend/app/database/schema.sql`. Statements must be idempotent (`CREATE ... IF NOT EXISTS`), because `init_db()` runs the whole script at every startup. Seed changes go in `init_db()`.
- Tests: `backend/tests/test_database.py`

**New market data source:**
- Implementation: a new module in `backend/app/market/` subclassing `MarketDataSource`. Wire it into `create_market_data_source` in `backend/app/market/factory.py`.
- Tests: add it to the contract suite in `backend/tests/market/test_contract.py`.

**Market utilities (seeds, ticker rules, formatting):**
- Shared helpers: `backend/app/market/` (`seeds.py`, `tickers.py`, `models.py`)

**LLM integration (planned):**
- Implementation: a new package, for example `backend/app/llm/`, plus a chat service in `backend/app/services/`. Chat history stores to `chat_messages`.

**Frontend (planned):**
- Implementation: `frontend/` as a Next.js TypeScript project with static export (PLAN.md §4). It must not import Python code. It talks only to `/api/*` and `/api/stream/*`.
- Build output: FastAPI serves it from a `static/` directory copied in the Dockerfile (PLAN.md §11). Static mounting is not yet in `backend/app/main.py`.

**Playwright E2E tests (planned):**
- Implementation: `test/` at the repo root, with its own dependencies, run from the host against the container.

**Utilities:**
- Shared helpers: the modules in `backend/app/market/` and `backend/app/database/` are the only shared code today. Put new cross-cutting helpers in `backend/app/services/` or a new `backend/app/core/` if they do not fit either.

## Special Directories

**`backend/.venv/` (created by `uv sync`):**
- Purpose: Python virtual environment
- Generated: Yes
- Committed: No

**`db/`:**
- Purpose: runtime SQLite file location outside Docker. Inside Docker the database is at `/app/db/finally.db` on the `finally-data` volume.
- Generated: Yes (`finally.db`)
- Committed: Directory only (`db/.gitkeep`)

**`.planning/codebase/`:**
- Purpose: generated codebase analysis for GSD commands
- Generated: Yes
- Committed: Managed by the orchestrator

**`.claude/gsd-core/`:**
- Purpose: GSD runtime and CLI support (`bin/gsd-tools.cjs` and `bin/lib/`)
- Generated: No, installed tooling
- Committed: Yes

---

*Structure analysis: 2026-12-14*
