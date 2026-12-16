---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# Testing Patterns

**Analysis Date:** 2026-12-14

Scope: backend only (`backend/tests/`). No frontend tests, and `test/` (Playwright E2E) does not exist yet.

## Test Framework

**Runner:**
- pytest `>=8` (dev dependency group in `backend/pyproject.toml`)
- pytest-asyncio `>=0.24`
- Config: `backend/pyproject.toml` under `[tool.pytest.ini_options]`:
  ```toml
  asyncio_mode = "auto"
  asyncio_default_fixture_loop_scope = "function"
  testpaths = ["tests"]
  ```
- `asyncio_mode = "auto"` means `async def test_...` and async fixtures need no decorator

**Assertion Library:**
- Plain `assert` statements (pytest rewriting)
- `pytest.approx` for floats: `assert statistics.stdev(returns) == pytest.approx(expected_sd, rel=0.03)` (`backend/tests/market/test_simulator.py`)
- `pytest.raises` for exceptions (used for `InvalidTickerError`, `backend/tests/market/test_models_cache_tickers.py`)

**Other dev tools:** `pytest-cov>=5` (coverage), `ruff>=0.8` (lint, see CONVENTIONS.md), `rich>=15.0.0` (used by the `market-demo` CLI)

**Run Commands:**
```bash
cd backend && uv sync                       # install deps including the dev group
cd backend && uv run pytest                 # run all tests
cd backend && uv run pytest tests/market    # run one directory
cd backend && uv run pytest tests/market/test_simulator.py::test_known_seed   # one test
cd backend && uv run pytest --cov=app --cov-report=term-missing              # coverage
cd backend && uv run ruff check . && uv run ruff format --check .            # lint and format
```
No watch-mode command is configured. The `pytest-cov` plugin is installed but no coverage threshold is set.

## Test File Organization

**Location:**
- Separate `tests/` tree, not co-located with source. Mirrors the `app/` package layout for the market package
- `tests/` is a package (`tests/__init__.py`), and so is `tests/market/` (`tests/market/__init__.py`). This lets tests import helpers as `from tests.asgi import read_stream`

**Naming:**
- Files: `test_<area>.py`
- Functions: `test_<behavior>` in plain English-ish snake_case: `test_prices_stay_positive_even_with_huge_volatility`, `test_init_is_idempotent_and_never_reseeds`, `test_stop_is_idempotent_and_leaves_no_task`, `test_can_restart_after_stop`
- Parametrized tests name the parameter set explicitly: `@pytest.mark.parametrize(("key", "expected"), [...])`

**Structure:**
```
backend/tests/
├── __init__.py
├── asgi.py                    # helper: drive an endless SSE stream in-process
├── conftest.py                # shared fixtures (db_path)
├── test_app.py                # FastAPI lifespan, /api/health, startup/shutdown wiring
├── test_database.py           # schema creation, seeding, idempotent init
└── market/
    ├── __init__.py
    ├── test_contract.py       # both MarketDataSource implementations behave the same
    ├── test_demo.py           # market-demo CLI rendering
    ├── test_massive.py        # Massive parsing, polling, backoff, EOD mode
    ├── test_models_cache_tickers.py   # PriceUpdate, PriceCache, normalize_ticker
    ├── test_simulator.py      # seeds, GBM maths, correlation, events, ticker set
    └── test_stream.py         # SSE event format, price_events loop, factory choice, route
```

## Test Structure

**Suite Organization:** Flat module-level functions grouped by comment dividers. Classes are not used.
```python
# backend/tests/market/test_simulator.py
# --- seeds ----------------------------------------------------------------

def test_known_seed():
    assert params_for("AAPL").seed_price == 190.0

# --- GBM maths --------------------------------------------------------------

def test_prices_stay_positive_even_with_huge_volatility():
    ...
```

**Header convention:** the first line of each test file is a comment with its repo path: `# backend/tests/market/test_contract.py`. Keep it for new files.

**Patterns:**
- Arrange, act, assert inline. Short tests, one behavior each, several asserts when they describe one contract (`test_add_remove_and_readd_resumes`)
- Explicit deterministic seeds for randomness: `GBMSimulator(seed=1)`, `SimulatorDataSource(cache, update_interval=0.01, seed=42)`
- Short timings in async tests: `update_interval=0.01`, `poll_interval=0.01`, followed by `await asyncio.sleep(0.05)`
- Idempotence and no-op cases are tested explicitly (`add_ticker` twice, `remove_ticker` twice, `stop` twice)
- Comparing two runs with the same seed to check determinism, and different seeds to check variety

**Setup and teardown:**
- Use fixtures with `yield` for async teardown:
  ```python
  @pytest.fixture(params=["simulator", "massive"])
  async def source(request):
      cache = PriceCache()
      ...
      yield src
      await src.stop()
  ```
  Source: `backend/tests/market/test_contract.py`
- Use `monkeypatch` for environment variables and module attributes: `monkeypatch.delenv("MASSIVE_API_KEY", raising=False)`, `monkeypatch.setattr(database, "DB_PATH", path)`
- Use `tmp_path` for any file-backed database; never write to the real `db/finally.db`

## Shared Fixtures

**`backend/tests/conftest.py`:**
```python
@pytest.fixture
def db_path(tmp_path, monkeypatch):
    """A fresh, initialized database used by every database function in the test."""
    path = tmp_path / "finally.db"
    monkeypatch.setattr(database, "DB_PATH", path)
    database.init_db()
    return path
```
Use `db_path` in any test that touches `app.database`. It redirects `DB_PATH` for the whole test.

**Module-level fixtures:** defined in the test file when only one file needs them, for example `running_app` in `backend/tests/test_app.py` (runs `lifespan(app)` as an async context manager).

## Mocking

**Framework:** no mocking library (`unittest.mock` is not used). Test doubles are built on the code's own seams:

1. **HTTP:** `httpx.MockTransport`, passed through the constructor's `transport` argument:
   ```python
   def massive_handler(request: httpx.Request) -> httpx.Response:
       tickers = request.url.params["tickers"].split(",")
       items = [{"ticker": t, "lastTrade": {"p": 100.0}, "prevDay": {"c": 99.0}} for t in tickers]
       return httpx.Response(200, json={"status": "OK", "tickers": items})

   source = MassiveDataSource(cache, api_key="k", poll_interval=0.01,
                              transport=httpx.MockTransport(massive_handler))
   ```
   Handlers may record calls into a list passed as an argument (`snapshot_handler(prices, calls)` in `test_massive.py`) and return a different status to test error paths.

2. **Time:** inject a clock function rather than patching `datetime`: `today=lambda: date(2026, 12, 11)` for `MassiveDataSource`. The simulator takes no clock at all; it is "pure and synchronous: no I/O, no clock" (`GBMSimulator` in `backend/app/market/simulator.py`), so tests drive it with `step()`.

3. **Randomness:** seeded `random.Random` via `seed=` parameters.

4. **Environment:** `monkeypatch.setenv` / `delenv` for `MASSIVE_API_KEY` (factory tests, app tests).

5. **Module attributes and methods:** `monkeypatch.setattr(database, "DB_PATH", path)` (`conftest.py`), `monkeypatch.setattr(massive_source.asyncio, "sleep", fake_sleep)` (`test_massive.py`), and `monkeypatch.setattr(source._sim, "step", flaky_step)` (`test_simulator.py`) to inject failures.

**Contract testing:** `backend/tests/market/test_contract.py` runs the same behavioural tests against every `MarketDataSource` implementation via `@pytest.fixture(params=["simulator", "massive"])`. Add any new source to that param list.

**What to Mock:**
- External HTTP (Massive) through `httpx.MockTransport`
- Time-dependent inputs through injected callables
- Randomness through seeds

**What NOT to Mock:**
- `PriceCache`: use the real one. It is fast and in-memory
- SQLite: use the real database in a `tmp_path` file via `db_path`
- The GBM maths: test the real simulator with a fixed seed

## Fixtures and Factories

**Test data:** inline literals. Payloads mirror the real API shapes, with the fields the parser reads:
```python
{"ticker": "AAPL", "lastTrade": {"p": 192.5, "t": 1765900799123456789}, "prevDay": {"c": 191.25}}
```
Timestamps use fixed constants: `TS = datetime(2026, 12, 11, 15, 30, 0, 500000, tzinfo=UTC)` (`test_models_cache_tickers.py`).

**Location:**
- Shared constants: none beyond `conftest.py`
- SSE helper: `backend/tests/asgi.py`, `read_stream(app, path, chunks_wanted, timeout)`. It calls the ASGI app directly and returns `(status, headers, chunks)`. Use it for streaming endpoints, because `httpx.ASGITransport` buffers the whole body and never returns for an endless SSE stream
- Non-streaming endpoints use `httpx.AsyncClient(transport=httpx.ASGITransport(app=...), base_url="http://test")` (see `test_app.py`)

## Coverage

**Requirements:** None enforced. `pytest-cov` is installed; no `fail_under` is configured.

**View Coverage:**
```bash
cd backend && uv run pytest --cov=app --cov-report=term-missing
```

## Test Types

**Unit tests:**
- Pure logic: `params_for`, `pick_price`, `parse_snapshot`, `parse_grouped_daily`, `PriceUpdate.direction`, `normalize_ticker`, `format_timestamp`, `format_prices_event`
- Simulator statistics: log-return standard deviation and drift match GBM within tolerance over 50,000 steps; sector correlations match expected values within 0.05; events move price 2-5%; no large moves without events

**Integration tests:**
- Database: real SQLite in `tmp_path`, checks schema, seeding, and that `init_db()` is idempotent and never re-seeds an emptied watchlist (`backend/tests/test_database.py`)
- App lifecycle: `lifespan(app)` runs the real database init and market source start/stop (`backend/tests/test_app.py`)
- Source lifecycle: start, add, remove, `set_tickers`, stop, restart, against both implementations (`test_contract.py`)
- SSE: the real `price_events` generator and the `/api/stream/prices` route, read through `tests/asgi.py` (`test_stream.py`)

**E2E tests:** Not used. The plan specifies Playwright in `test/`, which does not exist yet.

**Frontend tests:** Not applicable yet (`frontend/` does not exist).

## Common Patterns

**Async testing:**
```python
async def test_stop_is_idempotent_and_leaves_no_task(source):
    await source.start({"AAPL"})
    assert source.is_running
    await source.stop()
    await source.stop()
    assert not source.is_running
```
Short real sleeps (`await asyncio.sleep(0.05)`) let the background task produce at least one tick. Prefer this over sleeping for long periods. Wrap long-running calls in `asyncio.wait_for(..., timeout)` (see `tests/asgi.py`) so a hang fails rather than blocks.

**Error testing:**
```python
@pytest.mark.parametrize("raw", ["", "  ", "TOOLONG", "AB1", "A.BCD", "$AAPL", "BRK.", None])
def test_rejects_bad_tickers(raw):  # backend/tests/market/test_models_cache_tickers.py
    with pytest.raises(InvalidTickerError):
        normalize_ticker(raw)
```
Bad-input cases are parametrized over a list of invalid values. Error paths on HTTP sources are tested by returning an error status from the mock handler and asserting the next delay or mode (for example, 403 switches to EOD mode, 429 doubles the backoff up to `max_backoff`). Assert that no ERROR or WARNING record was logged when the path should be clean, using pytest's `caplog` fixture (`test_can_restart_after_stop`).

**Logging assertions:**
```python
assert not [r for r in caplog.records if r.levelname in ("ERROR", "WARNING")]
```

**Statistical tests:** use fixed seeds, large sample sizes and tolerances derived from the expected standard error (`4 * standard_error`), so they are deterministic and not flaky.

## Gaps

- No tests exist for `backend/app/database` write paths beyond seeding (trades, positions, snapshots are not implemented yet)
- No tests for the FastAPI routes beyond `/api/health` and the SSE stream (portfolio, trade, watchlist, chat routes are not implemented)
- No frontend or Playwright test infrastructure yet

---

*Testing analysis: 2026-12-14*
