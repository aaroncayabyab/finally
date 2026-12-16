---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# External Integrations

**Analysis Date:** 2026-12-14

## APIs & External Services

**Market data (implemented, optional):**
- Massive (formerly Polygon.io) REST API - Real market prices, used only when `MASSIVE_API_KEY` is set and non-blank.
  - Client: `httpx.AsyncClient` created in `backend/app/market/massive_source.py` (`MassiveDataSource._http`), base URL `https://api.massive.com`, timeout 10 s.
  - Endpoints used:
    - `/v2/snapshot/locale/us/markets/stocks/tickers` (`SNAPSHOT_PATH`) - batch snapshot for all priced tickers, comma-joined `tickers` query parameter. Polled every 15 s by default (`poll_interval=15.0`).
    - `/v2/aggs/grouped/locale/us/market/stocks/{day}` (`GROUPED_PATH`) - end-of-day grouped aggregates with `adjusted=true`, used for the previous-close / end-of-day fallback (refreshed hourly per `planning/MARKET_DATA_SUMMARY.md`).
  - Auth: `Authorization: Bearer <MASSIVE_API_KEY>` header (key deliberately kept out of URLs). Env var: `MASSIVE_API_KEY`.
  - Mode: REST polling, not WebSocket.
  - Plan constraints (from `planning/PLAN.md` §6): free Basic tier is end-of-day only, snapshots require a paid Starter tier with 15-minute delayed data. Responses are parsed by pure functions in `massive_source.py`.
  - Error handling: `httpx.HTTPStatusError` and transport/parse errors are logged and the loop continues; HTTP 401/403 produce a log message asking the user to check `MASSIVE_API_KEY` and plan.
  - Factory: `backend/app/market/factory.py` (`create_market_data_source`).

**Simulated market data (default, no external service):**
- Built-in GBM simulator in `backend/app/market/simulator.py` with seed prices and parameters in `backend/app/market/seeds.py`. No network calls, no SDK.

**AI / LLM (planned, not implemented):**
- OpenAI via LiteLLM, model `gpt-6-luna` per `planning/PLAN.md` §9. No client code, dependency, or import exists in `backend/`. `OPENAI_API_KEY` appears only in `.env.example`.
- `LLM_MOCK` flag is declared in `.env.example` but no code reads it yet.

## Data Storage

**Databases:**
- SQLite (single file `finally.db`)
  - Connection: no connection string or env var. Path resolved in `backend/app/database/__init__.py` (`DB_PATH`): `/app/db/finally.db` when `/app/db` exists (Docker), else `<repo>/db/finally.db`.
  - Client: Python standard library `sqlite3`, accessed through the `connect()` context manager (commit on success, rollback on error, `sqlite3.Row` row factory).
  - Schema: `backend/app/database/schema.sql` (idempotent), applied by `init_db()` at startup from the FastAPI lifespan in `backend/app/main.py`.
  - Seeding: default user `default` with $10,000 cash and the ten default watchlist tickers (`DEFAULT_USER` in `backend/app/database/__init__.py`).
  - Read helpers implemented: `get_watchlist_tickers`, `get_position_tickers`. Trade, watchlist-write, and portfolio write paths are not yet implemented.
  - Docker volume `finally-data` mounted at `/app/db`: planned, not present.

**File Storage:**
- Local filesystem only (the SQLite file). No object storage.

**Caching:**
- In-process only. `PriceCache` in `backend/app/market/cache.py` holds the latest price per ticker. No Redis or external cache.

## Authentication & Identity

**Auth Provider:**
- None. Single-user app with no login (`planning/PLAN.md` §2). Data is scoped by a hardcoded `user_id = "default"` column in the schema.
- The only credential used by implemented code is the Massive bearer token.

## Monitoring & Observability

**Error Tracking:**
- None detected.

**Logs:**
- Python standard `logging` module. Module loggers (e.g. `log = logging.getLogger(__name__)` in `backend/app/market/factory.py`). No log configuration or external sink in the code.

**Health check:**
- `GET /api/health` in `backend/app/main.py` returns `{"status": "ok"}`.

## CI/CD & Deployment

**Hosting:**
- Not yet deployed. Planned: single Docker container, optional AWS App Runner / Render (`planning/PLAN.md` §11). No Dockerfile or deploy configuration exists in the repo.

**CI Pipeline:**
- GitHub Actions workflows in `.github/workflows/`:
  - `claude-code-review.yml` - runs the Claude Code review action (`anthropics/claude-code-action@v1`) on pull requests, using the `CLAUDE_CODE_OAUTH_TOKEN` secret.
  - `claude.yml` - runs Claude Code on `@claude` mentions in issues and PR comments, same action and secret.
- No workflow runs the backend test suite (`uv run pytest`) or lint (`ruff`).

## Environment Configuration

**Required env vars (implemented code):**
- None are strictly required. The app starts with the simulator when `MASSIVE_API_KEY` is absent.
- `MASSIVE_API_KEY` - optional; selects the Massive REST source when non-blank.

**Declared for later milestones (`.env.example`):**
- `OPENAI_API_KEY` - needed for chat (not built).
- `LLM_MOCK` - deterministic chat mode for tests (not built).

**Secrets location:**
- Local `.env` file in the project root (present, gitignored by the `.env` rule in `.gitignore`). `.env.example` is the committed template. Values are intentionally not recorded in this document.
- GitHub Actions secret `CLAUDE_CODE_OAUTH_TOKEN` for the workflows above.

## Webhooks & Callbacks

**Incoming:**
- None. The only server endpoints are REST and SSE under `/api/*` (`GET /api/stream/prices` in `backend/app/market/stream.py`, `GET /api/health` in `backend/app/main.py`).

**Outgoing:**
- Massive REST calls only (see above). No webhooks.

---

*Integration audit: 2026-12-14*
