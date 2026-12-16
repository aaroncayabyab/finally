# Phase 1: Backend Trading API - Pattern Map

**Mapped:** 2026-12-15
**Files analyzed:** 24 (new + modified, from 01-RESEARCH.md "Recommended Project Structure")
**Analogs found:** 21 / 24

All analog paths are git-tracked (`git ls-files backend`).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `backend/app/main.py` (MOD: `create_app`, lifespan tasks) | config/composition root | event-driven (lifespan) | itself (lines 17-46) | exact |
| `backend/app/errors.py` (NEW) | utility (domain errors) | n/a | `backend/app/market/tickers.py` lines 9-10 | exact |
| `backend/app/api/__init__.py` (NEW) | route aggregator | request-response | `backend/app/market/__init__.py` (`__all__` surface) | role-match |
| `backend/app/api/deps.py` (NEW) | utility (DI) | request-response | `backend/app/main.py` lines 40-46 | exact (move) |
| `backend/app/api/errors.py` (NEW) | middleware (exception handlers) | request-response | none; RESEARCH Pattern 3 | no analog |
| `backend/app/api/schemas.py` (NEW) | model (request validation) | transform | `backend/app/market/tickers.py` (`normalize_ticker`) | partial |
| `backend/app/api/portfolio.py` (NEW) | route | request-response / CRUD | `backend/app/market/stream.py` lines 14, 57-64 | role-match |
| `backend/app/api/watchlist.py` (NEW) | route | CRUD | `backend/app/market/stream.py` | role-match |
| `backend/app/api/system.py` (NEW, health moved) | route | request-response | `backend/app/main.py` lines 35-37 | exact (move) |
| `backend/app/services/portfolio.py` (NEW) | service | CRUD (transactional) | `backend/app/services/pricing.py` | role-match |
| `backend/app/services/trading.py` (NEW, pure) | service (pure core) | transform | `backend/app/market/simulator.py` `GBMSimulator` (functional core) | partial |
| `backend/app/services/valuation.py` (NEW, pure) | service (pure) | transform | `backend/app/market/models.py` (`PriceUpdate`, `to_dict`) | partial |
| `backend/app/services/snapshots.py` (NEW) | service | batch | `backend/app/database/__init__.py` read helpers | partial |
| `backend/app/services/pricing.py` (MOD) | service | CRUD | itself | exact |
| `backend/app/tasks/periodic.py` (NEW) | utility (background loop) | event-driven | `backend/app/market/massive_source.py` `_poll_once` lines 180-186 | role-match |
| `backend/app/database/__init__.py` (MOD: env path, `transaction()`, `seed_defaults`, ORDER BY rowid) | model/db | CRUD | itself lines 21-82 | exact |
| `backend/app/market/stream.py` (MOD FIX-03 serialize-once) | route | streaming | itself lines 22-54 | exact |
| `backend/app/market/massive_source.py` (MOD FIX-02) | service | request-response (polling) | itself lines 192-212 | exact |
| `backend/app/market/demo.py` (MOD FIX-04) | utility | n/a | itself | exact |
| `backend/tests/conftest.py` (MOD autouse `isolate_db`) | test fixture | n/a | itself lines 6-12 | exact |
| `backend/tests/api/test_*.py` (NEW) | test | request-response | `backend/tests/test_app.py` lines 16-43 | exact |
| `backend/tests/services/test_*.py` (NEW) | test | transform/CRUD | `backend/tests/test_app.py` 67-79, `backend/tests/test_database.py` | role-match |
| `backend/tests/tasks/test_periodic.py` (NEW) | test | event-driven | `backend/tests/market/test_massive.py` | partial |
| `backend/tests/test_runtime_deps.py` (NEW) | test (subprocess) | n/a | none; RESEARCH Pattern 10 | no analog |

## Pattern Assignments

### `backend/app/main.py` (composition root, MOD)

**Analog:** itself. Current lifespan (lines 17-28) to extend per RESEARCH Pattern 7:
```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(priced_tickers())
    app.state.price_cache = cache
    app.state.market_source = source
    try:
        yield
    finally:
        await source.stop()
```
Keep: module docstring (lines 1-5) with the single-worker uvicorn command; `try/finally` around `yield`. Change: `priced_tickers()` -> `await asyncio.to_thread(priced_tickers)`; add `app.state.portfolio`; start tasks, cancel + `gather(..., return_exceptions=True)` before `source.stop()`. Replace `app = FastAPI(...)` (line 31) with `create_app()` then `app = create_app()`; existing tests import `app` and `lifespan` from `app.main` (tests/test_app.py:9), so both names must stay.

---

### `backend/app/api/deps.py` (DI)

**Analog:** `backend/app/main.py` lines 40-46 (move here, add `get_portfolio`):
```python
def get_price_cache(request: Request) -> PriceCache:
    return request.app.state.price_cache

def get_market_source(request: Request) -> MarketDataSource:
    return request.app.state.market_source
```

---

### `backend/app/api/system.py` (route)

**Analog:** `backend/app/main.py` lines 35-37:
```python
@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
```
Convert to `router = APIRouter()` style (see stream.py below). The `api_not_found` catch-all `/api/{path:path}` must be a separate router included last.

---

### `backend/app/api/portfolio.py`, `backend/app/api/watchlist.py` (routes)

**Analog:** `backend/app/market/stream.py`
Header + imports (lines 1-14):
```python
# backend/app/market/stream.py
"""GET /api/stream/prices: one SSE event per price tick with every priced ticker."""

import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .cache import PriceCache
from .models import PriceUpdate

router = APIRouter()
```
Handler shape (lines 57-59): full `/api/...` path in the decorator, state read from `request.app.state`. New routes should use `Depends(get_portfolio)` from `api/deps.py` instead of reading state inline. Routes never contain SQL or raise domain-to-HTTP conversions; they call `Portfolio` methods and let `api/errors.py` map `TradeRejected`->400, `NotOnWatchlist`->404, `InvalidTickerError`->422. DELETE returns `Response(status_code=204)`.

---

### `backend/app/errors.py` (domain errors)

**Analog:** `backend/app/market/tickers.py` lines 9-10:
```python
class InvalidTickerError(ValueError):
    """Raised for a malformed ticker. The API layer maps it to HTTP 422."""
```
Copy for `TradeRejected(ValueError)` (-> 400) and `NotOnWatchlist(LookupError)` (-> 404). Docstring states the HTTP mapping.

---

### `backend/app/api/schemas.py` (request models)

**Analog:** `backend/app/market/tickers.py` lines 13-20 (the validator to wrap):
```python
def normalize_ticker(raw: str) -> str:
    """Strip, uppercase and validate: 1-5 letters, optional class suffix (BRK.B)."""
    if not isinstance(raw, str):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    ticker = raw.strip().upper()
    if not _TICKER_RE.fullmatch(ticker):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    return ticker
```
Import via the package surface: `from app.market import normalize_ticker`. Use `Ticker = Annotated[str, AfterValidator(normalize_ticker)]` (InvalidTickerError is a ValueError, so Pydantic turns it into a 422). Full model code: RESEARCH Pattern 4.

---

### `backend/app/services/portfolio.py` (service) and `services/pricing.py` (MOD)

**Analog:** `backend/app/services/pricing.py` (whole file, lines 1-19):
```python
"""Keeps the priced ticker set equal to watchlist ∪ open positions (PLAN.md §6)."""

from app.database import get_position_tickers, get_watchlist_tickers
from app.market import MarketDataSource


def priced_tickers() -> set[str]:
    """The tickers that must be priced: the watchlist plus every open position."""
    return set(get_watchlist_tickers()) | set(get_position_tickers())


async def sync_priced_tickers(source: MarketDataSource) -> None:
    ...
    await source.set_tickers(priced_tickers())
```
Conventions to copy: PLAN section reference in docstring, imports from package surfaces (`app.market`, `app.database`), absolute `app.` imports. MOD: body becomes `await source.set_tickers(await asyncio.to_thread(priced_tickers))`. Add a `priced_tickers_in(conn)` variant for use inside a transaction. `Portfolio` structure: RESEARCH Pattern 2 (asyncio.Lock, `asyncio.to_thread(_unit)`, `set_tickers` after every commit).

---

### `backend/app/services/trading.py`, `valuation.py`, `snapshots.py` (pure cores)

**Analog (records):** `backend/app/market/models.py` line 11 + `to_dict` (line 37):
```python
@dataclass(frozen=True, slots=True)
class PriceUpdate:
    ticker: str
    price: float  # full precision; rounded only on output
    ...
    def to_dict(self) -> dict:
        """The SSE wire format of PLAN.md §6."""
```
Result types (`TradeResult`, `PortfolioView`, position rows) should be frozen slotted dataclasses with `to_dict()` producing the PLAN §8 JSON shape; round only on output. Functional-core / imperative-shell split mirrors `GBMSimulator` (pure, no clock) vs `SimulatorDataSource`: pass `now` and `conn` in, no `datetime.now()` inside pure functions (makes snapshot-tier tests deterministic). SQL wrappers take `conn: sqlite3.Connection` and `user_id: str = DEFAULT_USER`.

---

### `backend/app/database/__init__.py` (MOD)

**Analog:** itself.
Existing connect (lines 36-42) — keep for existing callers; add `transaction()` beside it (RESEARCH Pattern 1):
```python
@contextmanager
def connect(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    """A connection that commits on success and rolls back on error, then closes."""
    with closing(sqlite3.connect(db_path or DB_PATH)) as conn:
        conn.row_factory = sqlite3.Row
        with conn:
            yield conn
```
Path resolution (lines 21-28) — wrap `_default_db_path()` with `FINALLY_DB_PATH` env override (Pattern 5). Seed block (lines 55-64) — extract into `seed_defaults(conn, now, user_id)` with `ON CONFLICT` upsert, called by `init_db` and reset (Pattern 6). Read helper shape (lines 67-73); fix ORDER BY at line 71 to `ORDER BY added_at, rowid`:
```python
def get_watchlist_tickers(user_id: str = DEFAULT_USER, db_path: Path | None = None) -> list[str]:
    """Watched tickers, oldest first."""
    with connect(db_path) as conn:
        rows = conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, ticker", (user_id,)
        ).fetchall()
    return [r["ticker"] for r in rows]
```
`utc_now_iso()` (lines 31-33) is the timestamp source for all DB rows. Always reference `database.DB_PATH` at call time (never `from app.database import DB_PATH`).

---

### `backend/app/tasks/periodic.py` (background loop)

**Analog:** `backend/app/market/massive_source.py` lines 180-186 (loop never lets exceptions escape):
```python
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("Massive poll failed (%s): %s", type(exc).__name__, exc)
            return self._base_retry()
        except Exception:
            log.exception("Unexpected error in Massive poll")
            return self._base_retry()
```
Use module-level `log = logging.getLogger(__name__)`, `%s` lazy formatting, re-raise `asyncio.CancelledError`. Code: RESEARCH Pattern 7 `run_periodic`.

---

### `backend/app/market/stream.py` (MOD FIX-03)

**Analog:** itself lines 22-54. Keep `format_prices_event` (22-25) and `price_events` signature (28-33) unchanged — tests call it. Replace lines 46-50 so `cache.version` is compared first and the event string comes from a per-version memo `current_event(cache)` (RESEARCH Pattern 8).

---

### `backend/app/market/massive_source.py` (MOD FIX-02)

**Analog:** itself, `_delay_after_status` lines 192-212 (quoted in RESEARCH). Split the blended `(401, 403)` branch into 401 auth error / 403-snapshot warning / 403-eod error, adding provider `error` text from the response body. Leave 429 and default branches as-is.

---

### `backend/tests/conftest.py` (MOD)

**Analog:** itself lines 1-12:
```python
import pytest

import app.database as database


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    """A fresh, initialized database used by every database function in the test."""
    path = tmp_path / "finally.db"
    monkeypatch.setattr(database, "DB_PATH", path)
    database.init_db()
    return path
```
Add `@pytest.fixture(autouse=True) isolate_db` with the same `monkeypatch.setattr` (no init). Keep `db_path`.

---

### `backend/tests/api/test_*.py` (route tests)

**Analog:** `backend/tests/test_app.py` lines 16-43:
```python
@pytest.fixture
async def running_app(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app


async def test_health(running_app):
    transport = httpx.ASGITransport(app=running_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
```
Move `running_app` + a `client` fixture into `backend/tests/api/conftest.py`. Async tests need no marker (`asyncio_mode = "auto"`). For 500 tests use `ASGITransport(app=..., raise_app_exceptions=False)`. Each new test dir needs `__init__.py` (as `tests/market/__init__.py`). SSE tests use `tests/asgi.py::read_stream` (test_app.py line 47).

### `backend/tests/services/test_*.py`

**Analog:** `backend/tests/test_app.py` lines 67-79 — real `SimulatorDataSource(PriceCache(), update_interval=10, seed=1)`, seed DB rows via `with connect() as conn:`, then assert on `source.get_tickers()` / cache. Use this for `Portfolio` tests; pure modules (`trading`, `valuation`, `snapshots`) get plain function tests with fixed `now`.

## Shared Patterns

### File header and docstrings
**Source:** `backend/app/market/stream.py` lines 1-2, `backend/app/services/pricing.py` line 1
```python
# backend/app/api/portfolio.py
"""GET/POST /api/portfolio...: ... (PLAN.md §8)."""
```
Apply to all new files. Section dividers `# --- name ---` in long files.

### Package public surface
**Source:** `backend/app/market/__init__.py` lines 1-20 — re-export with sorted `__all__`. Apply to `app/api/__init__.py` (exports `api_router`, `api_not_found`).

### Database access
**Source:** `backend/app/database/__init__.py` lines 36-42, 67-73. Parameterized SQL, `user_id: str = DEFAULT_USER` kwarg, `sqlite3.Row` access by name. Mutations: one `transaction()` block (BEGIN IMMEDIATE) covering check + cash + position + trade insert + snapshot; blocking DB work runs via `asyncio.to_thread`.

### Error handling
**Source:** `backend/app/market/tickers.py` 9-10 (domain errors as ValueError/LookupError subclasses); services never raise `HTTPException`; only `api/errors.py` maps to `{"detail": str}`.

### Logging
**Source:** `backend/app/market/massive_source.py` — `log = logging.getLogger(__name__)`, `%s` formatting, `log.exception` for unexpected errors.

### Dependency injection / tunables
Keyword args with defaults for intervals (`SNAPSHOT_SECONDS`, `CLEANUP_SECONDS` as module constants or `create_app` kwargs) so tests shrink timing — same as `poll_interval`/`keepalive` in `stream.py` lines 28-33.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `backend/app/api/errors.py` | middleware | request-response | No exception handlers exist yet; use RESEARCH Pattern 3 |
| `backend/tests/test_runtime_deps.py` | test | subprocess | No subprocess tests exist; use RESEARCH Pattern 10 |
| Static frontend mount in `create_app` | config | file-I/O | No static serving yet; use RESEARCH Pattern 7 |

## Metadata

**Analog search scope:** `backend/app/**`, `backend/tests/**`
**Files scanned:** 33 tracked backend files
**Pattern extraction date:** 2026-12-15
