---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# Technology Stack

**Analysis Date:** 2026-12-14

## Languages

**Primary:**
- Python 3.12+ - All implemented code: `backend/app/` (FastAPI app, market data, database helpers, services) and `backend/tests/`. Declared via `requires-python = ">=3.12"` in `backend/pyproject.toml`. Tests run on 3.12 and 3.13 per `planning/MARKET_DATA_SUMMARY.md`.

**Secondary:**
- SQL (SQLite dialect) - Schema in `backend/app/database/schema.sql`.
- TypeScript / Node - Planned only (`frontend/`). Not present in the repository.

## Runtime

**Environment:**
- CPython 3.12+ (no `.python-version` file in the repo)
- Single process, single worker. Uvicorn must run with `--workers 1` because the price cache and background data source live in process memory (`backend/app/main.py` docstring).
- ASGI server: uvicorn (`uvicorn[standard]`)

**Package Manager:**
- `uv` (Astral). Project is a uv project rooted at `backend/`.
- Lockfile: present, `backend/uv.lock`
- Build backend: `hatchling` (`[build-system]` in `backend/pyproject.toml`), wheel packages `app`.

## Frameworks

**Core:**
- FastAPI 0.168.1 (locked) - HTTP API and SSE streaming. App object in `backend/app/main.py`; the SSE router is `backend/app/market/stream.py` (`GET /api/stream/prices`).
- Starlette 1.10.0 (locked, transitive via FastAPI) - `StreamingResponse` used for SSE.
- Uvicorn 0.57.0 (locked) - ASGI server, with `standard` extras.

**Testing:**
- pytest 9.2.0 (locked) - Test runner. Config in `backend/pyproject.toml` (`[tool.pytest.ini_options]`, `asyncio_mode = "auto"`, `testpaths = ["tests"]`).
- pytest-asyncio (dev group, `>=0.24`) - Async test support.
- pytest-cov (dev group, `>=5`) - Coverage (96 % line coverage reported in `planning/MARKET_DATA_SUMMARY.md`).
- Test helpers: `backend/tests/asgi.py` (in-process driver for endless ASGI streams), `backend/tests/conftest.py` (per-test database fixture).

**Build/Dev:**
- Ruff 0.17.7 (locked, dev group `>=0.8`) - Lint and format. Config: `[tool.ruff]` in `backend/pyproject.toml`, `line-length = 100`, `target-version = "py312"`, rule sets `E, F, W, I, UP, B`.
- Hatchling - Build backend (see Package Manager).
- Rich 15.0.0 (locked, dev group only) - Terminal dashboard for `uv run market-demo` (`backend/app/market/demo.py`). Not a runtime dependency of the server.

## Key Dependencies

**Critical (runtime, from `backend/pyproject.toml`):**
- `fastapi>=0.115` - Web framework and routing; resolved 0.168.1.
- `uvicorn[standard]>=0.32` - Serves the app; resolved 0.57.0.
- `httpx>=0.27` - Async HTTP client used by the Massive REST poller in `backend/app/market/massive_source.py` (resolved 0.29.0). Also supports `httpx.MockTransport` in tests.

**Infrastructure:**
- `sqlite3` (Python standard library) - Database access in `backend/app/database/__init__.py` via `connect()`, `init_db()`, and the read helpers. No ORM.
- Standard library only for the simulator (`backend/app/market/simulator.py`): `math`, `random`, `hashlib`, `statistics`, `asyncio`, `threading`.
- `pydantic` 2.14.4 (locked, transitive via FastAPI) - Not imported directly by application code as far as the scan shows.

**Not yet present (planned in `planning/PLAN.md` §9):**
- LiteLLM (`>=1.101.0` required by the plan) and the OpenAI client for chat. No import or dependency exists in `backend/`.

## Configuration

**Environment:**
- Runtime configuration is read from environment variables. Only these are read by code:
  - `MASSIVE_API_KEY` - read in `backend/app/market/factory.py` and `backend/app/market/demo.py`. Non-blank value selects the Massive REST source; otherwise the built-in simulator is used.
- Declared in the template `.env.example` but not yet read by code: `OPENAI_API_KEY`, `LLM_MOCK` (chat not built).
- A `.env` file exists in the project root (gitignored by the `.env` rule in `.gitignore`). Its contents are not documented here.
- Template: `.env.example` (committed). Copy to `.env` for local use.
- No settings module or config library (no pydantic-settings, no dotenv loader). Variables are read directly from `os.environ`.

**Database location:**
- `backend/app/database/__init__.py` resolves `DB_PATH` to `/app/db/finally.db` when that directory exists (Docker), otherwise `<repo>/db/finally.db`. File name: `finally.db`. The top-level `db/` directory holds only `.gitkeep`.

**Build:**
- `backend/pyproject.toml` - project metadata, dependencies, script entry `market-demo = "app.market.demo:main"`, pytest and ruff config.
- `backend/uv.lock` - pinned dependency graph.
- Dockerfile, docker-compose.yml, and start/stop scripts described in `planning/PLAN.md` §11 are not present in the repository.

## Platform Requirements

**Development:**
- Python 3.12 or newer
- `uv` for dependency management: `cd backend && uv sync`
- Optional: a terminal with enough width for `uv run market-demo`
- No Node.js toolchain is required yet (no frontend exists)

**Commands (from `planning/MARKET_DATA_SUMMARY.md`, run from `backend/`):**
```bash
uv sync
uv run pytest
uv run market-demo
uv run python -m app.market 5
uv run uvicorn app.main:app --port 8000 --workers 1
```

**Production:**
- Target per plan: a single Docker container (Node build stage, then Python 3.12 slim) serving FastAPI on port 8000 with a single uvicorn worker, SQLite in the `finally-data` volume mounted at `/app/db`. Planned only: no Dockerfile exists yet.

---

*Stack analysis: 2026-12-14*
