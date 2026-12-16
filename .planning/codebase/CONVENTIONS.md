---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# Coding Conventions

**Analysis Date:** 2026-12-14

Scope: only the backend is implemented. Everything under `backend/` (Python 3.12, FastAPI, sqlite3, httpx). `frontend/`, `test/` and `scripts/` do not exist yet, so no frontend or E2E conventions are documented here.

## Naming Patterns

**Files:**
- Lowercase snake_case modules: `backend/app/market/massive_source.py`, `backend/app/market/stream.py`, `backend/app/services/pricing.py`
- Package `__init__.py` files re-export the public API with `__all__`: `backend/app/market/__init__.py`
- Tests mirror source modules by name: `backend/tests/market/test_simulator.py` covers `app/market/simulator.py`. Test files use `test_<topic>.py`, and cross-cutting names are used when a file spans two modules (`test_models_cache_tickers.py`)
- SQL schema lives beside the Python that loads it: `backend/app/database/schema.sql`, read via `Path(__file__).with_name("schema.sql")` in `backend/app/database/__init__.py`

**Functions:**
- snake_case, verb-first: `create_market_data_source`, `normalize_ticker`, `parse_snapshot`, `pick_price`, `init_db`, `sync_priced_tickers`
- Private helpers are prefixed with a single underscore: `_poll_snapshot`, `_refresh_eod`, `_http`, `_write_eod`, `_default_db_path`, `_log_returns` (tests)
- Async methods use `async def` directly; there is no `*_async` suffix (`start`, `stop`, `add_ticker`, `remove_ticker`)
- Boolean-ish getters: `is_running` (property), `get_tickers()`, `get_all()`, `get_price()`

**Variables:**
- snake_case; module-level constants are UPPER_SNAKE_CASE: `TRADING_SECONDS_PER_YEAR`, `DEMO_TIME_SCALE`, `POLL_SECONDS`, `KEEPALIVE_SECONDS`, `DEFAULT_WATCHLIST`, `DB_PATH`, `MAX_LOOKBACK_DAYS` (`backend/app/market/stream.py`, `backend/app/market/simulator.py`, `backend/app/database/__init__.py`, `backend/app/market/massive_source.py`)
- Logger is always the module-level `log` (not `logger`): `log = logging.getLogger(__name__)` in `backend/app/market/simulator.py`, `backend/app/market/factory.py`, `backend/app/market/massive_source.py`

**Types and classes:**
- PascalCase: `PriceCache`, `PriceUpdate`, `MarketDataSource`, `GBMSimulator`, `SimulatorDataSource`, `MassiveDataSource`, `TickerParams`, `InvalidTickerError`
- Value objects are frozen, slotted dataclasses: `@dataclass(frozen=True, slots=True)` in `backend/app/market/models.py` and `backend/app/market/seeds.py`
- Type aliases use `Literal`: `Direction = Literal["up", "down", "flat"]` (`backend/app/market/models.py`), `Mode` in `massive_source.py`
- Exception classes end in `Error`: `InvalidTickerError(ValueError)` in `backend/app/market/tickers.py`

**Ticker symbols:** always normalized to uppercase, stripped and validated by `normalize_ticker()` before reaching any data source (`backend/app/market/tickers.py`). Data sources receive already-normalized tickers and do not re-validate them.

## Code Style

**Formatting:**
- No formatter config is committed (no `.prettierrc`, no `[tool.black]`). Ruff is the only formatter/linter declared, so write code in ruff-format style (double quotes, trailing commas in multi-line literals, 4-space indent)
- Line length: 100 (`[tool.ruff] line-length = 100` in `backend/pyproject.toml`)
- Target version: `py312` (`target-version = "py312"`)

**Linting:**
- Ruff, configured in `backend/pyproject.toml` under `[tool.ruff.lint]`: `select = ["E", "F", "W", "I", "UP", "B"]`
- `I` (isort) is active, so imports are grouped stdlib / third-party / first-party (`app`) with blank lines between groups. Example from `backend/app/market/massive_source.py`:
  ```python
  import asyncio
  import logging
  from collections.abc import Callable, Iterable

  import httpx

  from .cache import PriceCache
  from .interface import MarketDataSource
  ```
- `UP` (pyupgrade) is active: use modern syntax. `X | None` instead of `Optional[X]`, `collections.abc` for `Iterable`/`Callable`, `datetime.UTC` instead of `timezone.utc` (`backend/app/market/models.py`)
- No ruff run is enforced in CI (`.github/workflows/` only contains Claude review workflows). Run `ruff check` and `ruff format` locally before committing

**Language features in use:**
- `from __future__` is not used. Python 3.12 syntax is assumed
- `itertools.pairwise` and `statistics` appear in tests
- `dataclass(slots=True)` and `frozen=True` are the norm for data records

## Import Organization

**Order:**
1. Standard library (`asyncio`, `logging`, `sqlite3`, `pathlib`, `collections.abc`)
2. Third-party (`fastapi`, `httpx`, `pytest`)
3. Intra-package: relative imports (`from .cache import PriceCache`) inside `app/market/`, absolute imports (`from app.database import ...`) from outside the package (`app/main.py`, `app/services/pricing.py`)

**Path aliases:** None. The package root is `app` (the `backend/` directory is the working root for `uvicorn app.main:app` and `pytest`).

**Barrel files:**
- `backend/app/market/__init__.py` is the public surface of the market package. Other code imports `from app.market import PriceCache, MarketDataSource, create_market_data_source, normalize_ticker` rather than reaching into submodules
- Heavy or optional backends are imported lazily inside the factory to keep startup cheap and avoid importing `httpx` paths unnecessarily: `from .massive_source import MassiveDataSource` inside `create_market_data_source` (`backend/app/market/factory.py`)
- Tests import submodules directly when they need private-ish helpers (`from app.market.massive_source import parse_snapshot`) and `from app.market.seeds import SEED_PRICES, TickerParams, params_for`

## Error Handling

**Patterns:**
- Domain errors are small `ValueError` subclasses; the API layer maps them to HTTP codes (per the plan, `InvalidTickerError` becomes 422). Example: `backend/app/market/tickers.py`
- Background loops never let exceptions escape. `MassiveDataSource._poll_once` catches, classifies and returns the next delay:
  - `httpx.HTTPStatusError` goes to `_delay_after_status(status)`, which handles 403 (switch to EOD mode), 401/403 (log error, back off), 429 (exponential backoff capped at `max_backoff`), and everything else (keep last prices)
  - `httpx.HTTPError`, `ValueError`, `KeyError`, `TypeError` log a warning and retry
  - `Exception` logs with `log.exception(...)` and retries
  - Source: `backend/app/market/massive_source.py`
- Cancellation is handled explicitly in `stop()`: cancel the task, `await` it, swallow `asyncio.CancelledError`, then close the HTTP client (`backend/app/market/massive_source.py`)
- Parsers are defensive and return `None` or skip rows rather than raising for missing data. `pick_price` falls back through `lastTrade.p`, `min.c`, `day.c`, `prevDay.c` and treats `0` as missing (`backend/app/market/massive_source.py`). `parse_snapshot` skips items with no usable price
- Database access uses a context manager that commits on success and rolls back on error, then closes the connection. Always use it:
  ```python
  with connect() as conn:
      rows = conn.execute("SELECT ticker FROM watchlist WHERE user_id = ?", (user_id,)).fetchall()
  ```
  Source: `backend/app/database/__init__.py`. Always pass SQL parameters with `?` placeholders, never string formatting
- Quantities and money are `float` in the code so far; the plan requires 4-decimal quantities, handled at the API layer

## Logging

**Framework:** standard library `logging`, one module logger per file: `log = logging.getLogger(__name__)`. No `print` in library code. (`backend/app/market/demo.py` is a CLI and uses `rich` for output, which is not logging.)

**Levels in use:**
- `log.info`: one-time startup choices (`"Market data source: Massive REST API"`) in `backend/app/market/factory.py`
- `log.warning`: recoverable external failures (`"Massive poll failed (%s): %s"`, rate limits, unexpected HTTP status)
- `log.error`: configuration problems the user must fix (bad API key or plan)
- `log.exception`: unexpected errors, with traceback
- Use `%s`-style lazy formatting, not f-strings, in log calls

## Comments

**When to comment:**
- Module docstring on every file, starting with the path as a comment on line 1 in many files: `# backend/app/market/cache.py` followed by a one-line docstring. Keep this pattern for new files
- Comments explain *why*, especially for domain numbers and rate limits: the `DEMO_TIME_SCALE` block in `backend/app/market/simulator.py` explains the 10x factor; the Massive backoff comments explain the 5 calls/min limit
- Cross-reference the plan by section when a rule comes from it: `(PLAN.md §6)` in `backend/app/market/models.py`, `"""... (PLAN.md §7)."""` in `backend/app/database/__init__.py`
- Inline `# comment` after code for short clarifications, two spaces before `#`

**Docstrings:**
- Triple-double-quoted, one-line summary when possible, longer body after a blank line. Imperative or noun-phrase summaries: `"""Cancel the background task, wait for it and release resources. Safe to call twice."""`
- Abstract methods document the contract (`backend/app/market/interface.py`), including behavior differences between implementations ("Simulator: ... Massive: the price stays None until...")
- No Sphinx or Google-style parameter sections; Args/Returns blocks are not used. Describe parameters in prose
- Section dividers inside long files use `# --- name ---` lines (`# --- interface ---`, `# --- polling loop ---`, `# --- ticker set ---`). Keep this style

## Function Design

**Size:** Functions are small. Long logic is split into private helpers (e.g. `_refresh_eod` calls `_grouped_daily` and `_write_eod`). `demo.py` (325 lines) is the largest source file.

**Parameters:**
- Keyword arguments with defaults for tunables, so tests can shrink timing: `poll_interval`, `update_interval`, `error_retry`, `max_backoff`, `time_scale`, `event_probability`
- Dependency injection for I/O: `transport: httpx.AsyncBaseTransport | None` (tests pass `httpx.MockTransport`), `today: Callable[[], date] | None` (tests pass a fixed date), `db_path: Path | None` on every database helper, `is_disconnected` callable in `price_events`
- Pass `Path | None` and fall back to module default: `db_path or DB_PATH`

**Return values:**
- Explicit return type annotations on all public functions and methods
- Return copies, not internal state: `get_tickers()` returns `set(self._tickers)`, `get_all()` returns `dict(self._prices)`
- Return `None` for "no data" instead of raising (`get_price`, `pick_price`)

## Module Design

**Exports:**
- Public names are declared in `__all__` in package `__init__.py` files
- Single-underscore names are private to the module. Do not import them from other packages

**Concurrency conventions:**
- The `PriceCache` is the only shared mutable structure and is guarded by `threading.Lock` (`backend/app/market/cache.py`). Every read and write goes through the lock, and reads return copies
- The cache's `version` counter increments on every write so SSE readers can skip unchanged state
- Background work is an `asyncio.Task` stored in `self._task`; `is_running` is `self._task is not None and not self._task.done()`
- The design assumes one process and one event loop. Do not add workers

**Barrel files:** `backend/app/market/__init__.py` and `backend/app/services/__init__.py` (single line). `backend/app/__init__.py` and `backend/app/database/__init__.py` contain logic (the database module is both package and implementation)

## Patterns to Follow for New Code

- New data sources: subclass `MarketDataSource`, implement the six abstract methods, and add a contract test entry in `backend/tests/market/test_contract.py`
- New data records: `@dataclass(frozen=True, slots=True)` with a `to_dict()` returning the wire format, timestamps formatted by `format_timestamp`
- New database access: use `connect()` as a context manager, parameterized SQL, and a `user_id: str = DEFAULT_USER` keyword argument
- New HTTP calls: use a shared `httpx.AsyncClient` created lazily and closed in `stop()`; put the API key in a header, never in the URL

---

*Convention analysis: 2026-12-14*
