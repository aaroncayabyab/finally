# Market Data Backend: Summary

The single reference for FinAlly's market data backend as built: what it does, how it fits together, how to use it from other parts of the app, and how to run, test and demo it. It reflects the code in `backend/` on 2026-12-14. Where this document and the code disagree, the code wins.

Requirements come from [PLAN.md](PLAN.md) §6 (market data), §7 (database), §8 (errors) and §12 (testing). The design history, the API research and the code review are in [archived/](archived/) (see §15).

---

## 1. Status

| Area | State |
|---|---|
| Price cache, `PriceUpdate` model, ticker validation | Done |
| `MarketDataSource` interface, factory | Done |
| GBM simulator (default source) | Done |
| Massive REST client (snapshot mode, plus end-of-day fallback on the free plan) | Done |
| SSE stream `GET /api/stream/prices` | Done, and served by the app |
| App wiring (`app/main.py`), `/api/health` | Done |
| Database (`app/database/`): full PLAN §7 schema, seed and the read helpers market data needs | Done (the read helpers only; trade, watchlist and portfolio writes belong to the next milestone) |
| Priced-set sync (`app/services/pricing.py`) | Done; must be called by the next milestone's routes (§10) |
| Terminal demo `uv run market-demo` | Done |
| Tests | **102 passing**, 96 % line coverage, Python 3.12 and 3.13 |
| Code review | All findings resolved ([archived/MARKET_DATA_REVIEW.md](archived/MARKET_DATA_REVIEW.md)) |

---

## 2. Quick start

All commands run from `backend/`.

```bash
uv sync                                   # install runtime + dev dependencies
uv run pytest                             # 102 tests, about 4 s
uv run market-demo                        # live terminal dashboard (Ctrl+C to quit)
uv run python -m app.market 5             # plain-text price printout for 5 s
uv run uvicorn app.main:app --port 8000 --workers 1   # the API
curl -N http://127.0.0.1:8000/api/stream/prices        # watch the SSE stream
```

Set `MASSIVE_API_KEY` to use real market data instead of the simulator. Everything else is the same.

---

## 3. Architecture

```
                 startup (lifespan in app/main.py)
                        │  init_db(), then priced_tickers() = watchlist ∪ positions
                        ▼
          create_market_data_source(cache)  ── reads MASSIVE_API_KEY
                        │
         ┌──────────────┴───────────────┐
         ▼                              ▼
 SimulatorDataSource            MassiveDataSource
  GBMSimulator.step()            httpx → api.massive.com
  every 0.5 s                    snapshot every 15 s, or end-of-day hourly
         │ cache.update()               │ cache.update()
         └──────────────┬───────────────┘
                        ▼
                   PriceCache  (in memory, one per process, versioned)
                        │ get / get_all / snapshot (read-only)
     ┌──────────────┬───┴──────────┬──────────────────┬───────────────┐
     ▼              ▼              ▼                  ▼               ▼
 SSE stream    trade service   GET /api/portfolio  GET /api/watchlist  chat context
```

Rules every agent must keep:

1. **One writer.** Only the active data source calls `cache.update()` and `cache.remove()`.
2. **Readers never ask the source for prices.** They read the cache. A missing entry means no price yet: `null` in API responses, and trades are rejected with `400`.
3. **The app decides which tickers are priced**, not the source. Sources never touch the database. They are told what to price through `add_ticker`, `remove_ticker` and `set_tickers`, normally via `sync_priced_tickers` (§10).
4. **One process, one worker, one event loop.** Run uvicorn with `--workers 1`.
5. **Background tasks never die.** Every error in a tick or poll loop is logged, and the loop carries on.

---

## 4. Module map

```
backend/
├── pyproject.toml            # hatchling package; script `market-demo`; ruff + pytest config
├── uv.lock
├── app/
│   ├── main.py               # FastAPI app: lifespan, /api/health, SSE router, dependencies
│   ├── database/
│   │   ├── __init__.py       # DB_PATH, connect, init_db, get_watchlist_tickers, get_position_tickers
│   │   └── schema.sql        # PLAN §7 tables (idempotent)
│   ├── services/
│   │   └── pricing.py        # priced_tickers, sync_priced_tickers
│   └── market/
│       ├── __init__.py       # public exports (see §5)
│       ├── models.py         # PriceUpdate, format_timestamp
│       ├── tickers.py        # normalize_ticker, InvalidTickerError
│       ├── cache.py          # PriceCache
│       ├── interface.py      # MarketDataSource (ABC)
│       ├── factory.py        # create_market_data_source
│       ├── seeds.py          # TickerParams, SEED_PRICES, SECTORS, params_for
│       ├── simulator.py      # GBMSimulator, SimulatorDataSource
│       ├── massive_source.py # MassiveDataSource and pure parsing functions
│       ├── stream.py         # SSE router and generator
│       ├── demo.py           # rich terminal dashboard (`uv run market-demo`)
│       └── __main__.py       # plain-text demo (`python -m app.market`)
└── tests/
    ├── asgi.py               # in-process driver for endless ASGI streams
    ├── conftest.py           # db_path fixture: a fresh database per test
    ├── test_app.py           # lifespan, health, SSE end to end, priced-set sync
    ├── test_database.py      # schema, seed, idempotency, rollback
    └── market/               # models/cache/tickers, simulator, massive, contract, stream, demo
```

Other backend code imports from `app.market` only:

```python
from app.market import (
    InvalidTickerError, MarketDataSource, PriceCache, PriceUpdate,
    create_market_data_source, normalize_ticker,
)
```

Dependencies: `fastapi`, `uvicorn[standard]` and `httpx` at runtime. The simulator uses only the standard library. Dev dependencies: `pytest`, `pytest-asyncio`, `pytest-cov`, `ruff`, and `rich` (demo only).

---

## 5. Core API

### 5.1 `PriceUpdate` (`models.py`)

An immutable record (a frozen dataclass), one per ticker.

| Field / property | Meaning |
|---|---|
| `ticker` | Normalized symbol |
| `price` | Latest price, full precision (rounded only on output) |
| `previous_price` | The price this update replaced; equals `price` on the first update |
| `reference_price` | Session-start price (simulator) or previous close (Massive) |
| `timestamp` | Timezone-aware UTC datetime |
| `direction` | `"up"`, `"down"` or `"flat"`, comparing the **unrounded** `price` with `previous_price` |
| `change_percent` | `(price - reference) / reference * 100`; `0.0` if the reference is 0 |
| `to_dict()` | SSE wire format: prices rounded to 2 decimals, timestamp `2026-12-11T15:30:00.500Z` |

`format_timestamp` always writes UTC with a `Z`. Naive datetimes are treated as UTC.

> **Frontend note:** `direction` can be `"up"` while both prices round to the same cents. Flash on a change in the **displayed** price (PLAN §10), not on `direction` alone.

### 5.2 `normalize_ticker` (`tickers.py`)

Strips whitespace, uppercases, and validates against `[A-Z]{1,5}(\.[A-Z]{1,2})?`. `"aapl "` → `"AAPL"`, `"brk.b"` → `"BRK.B"`. Anything else raises `InvalidTickerError`, a `ValueError` that the API maps to `422`. Only the API, chat and demo layers call it; sources assume normalized input.

### 5.3 `PriceCache` (`cache.py`)

| Method | Use |
|---|---|
| `update(ticker, price, reference_price, timestamp=None)` | Writer only. Sets `previous_price` from the old entry; bumps the version |
| `get(ticker)` / `get_price(ticker)` | The entry or price, or `None` |
| `get_all()` | A copy, safe to iterate |
| `snapshot()` | `(version, copy)` read together under the lock |
| `remove(ticker)` / `clear()` | Writer only |
| `version` | Increases on every change; lets readers skip work when nothing changed |
| `len(cache)`, `ticker in cache` | Convenience |

It is thread-safe (a lock) as insurance, although everything currently runs on the event loop.

### 5.4 `MarketDataSource` (`interface.py`)

```python
class MarketDataSource(ABC):
    name: str                         # "simulator" or "massive"
    cache: PriceCache
    is_running: bool                  # property: background task alive
    async def start(tickers)          # begin pricing; returns promptly
    async def stop()                  # cancel task, release resources; idempotent
    async def add_ticker(ticker)      # no-op if already priced
    async def remove_ticker(ticker)   # drops the cache entry immediately; no-op if unknown
    def get_tickers() -> set[str]     # a copy
    async def set_tickers(tickers)    # make the priced set exactly this (remove, then add, sorted)
```

The contract, tested against both sources in `test_contract.py`:

1. After `start`, every ticker gets a cache entry, except tickers Massive does not know.
2. `add_ticker` is idempotent. `remove_ticker` removes the entry at once, and later ticks or polls never bring it back.
3. `get_tickers()` returns a copy.
4. A background error is logged and never ends the task.
5. `stop()` is idempotent and leaves no running task. **A stopped source can be started again.**

| | Simulator | Massive |
|---|---|---|
| `start` | Prices every ticker synchronously, then ticks every 0.5 s | Starts polling; the first poll is immediate |
| `add_ticker` | Priced before it returns (seed price, or the last price if re-added) | Priced at the next poll; immediately in end-of-day mode once data is loaded |
| `remove_ticker` | Removed from the simulation and the cache | Removed from the poll set and the cache; a response already in flight ignores it |

### 5.5 Factory (`factory.py`)

`create_market_data_source(cache)` returns `MassiveDataSource` if `MASSIVE_API_KEY` is set and not blank, otherwise `SimulatorDataSource`. The key is never logged, and `httpx` is imported lazily, only on the Massive path.

---

## 6. Simulator

**Model.** Geometric Brownian motion each tick:

```
S(t+Δt) = S(t) · exp((μ − σ²/2)·Δt + σ·√Δt·Z)
```

- **Δt** is measured in years of trading time (252 × 6.5 h = 5,896,800 s), times `time_scale`. **The app runs at `DEMO_TIME_SCALE = 10`**: 10 s of market time per real second. AAPL (σ = 0.25) then moves about 4-5 cents a tick and about 0.6 % in 5 minutes, which is the sparkline window. `GBMSimulator` itself defaults to real time (`time_scale=1`), and the maths tests use that.
- **Correlation** comes from a factor model: `Z_i = β_m·M + β_s·F_sector + √(1−β_m²−β_s²)·ε_i`. Tickers can be added and removed without rebuilding a matrix. Within a sector the correlation is 0.61 (β = 0.5 / 0.6); across sectors it is 0.25.
- **Events:** each ticker has a 0.0005 chance per tick of a 2-5 % jump, up or down. With 10 tickers that is one jump about every 100 s somewhere on the watchlist.
- **Floor:** prices never go below $0.01.

**Seeds (`seeds.py`).** The default watchlist has fixed seeds: AAPL 190, GOOGL 175, MSFT 420, AMZN 185, NVDA 140, META 580, NFLX 110 (tech); TSLA 250 (auto); JPM 220, V 290 (finance). Any other valid ticker gets parameters derived from the SHA-256 of its symbol, which are the same on every machine and every run. The price is log-uniform between $10 and $500, σ is between 0.20 and 0.60, and the sector is `other`. Examples: `PYPL` → $125.64, σ 0.32; `ZZZZ` → $99.66.

**Session behaviour.** `reference_price` is the seed, kept even if the ticker is removed and added again, in which case its price resumes from the last simulated value. Nothing is persisted, so prices restart from their seeds when the backend restarts, while positions persist. PLAN §6 accepts this.

`GBMSimulator` is pure and synchronous: no clock, no I/O, and seedable. `SimulatorDataSource` is the thin async adapter. Its tick loop runs `step()` and the cache writes between `await`s, so no locking is needed.

---

## 7. Massive client

Massive is Polygon.io under a new name. The client uses `httpx.AsyncClient` against `https://api.massive.com`, with the key in an `Authorization: Bearer` header, never in URLs. The client is created on first use and closed by `stop()`.

### 7.1 Modes (chosen automatically)

| Mode | When | Endpoint | Interval | `price` | `reference_price` |
|---|---|---|---|---|---|
| `snapshot` | Plan has snapshots (Starter and above; 15 min delayed below Advanced) | `GET /v2/snapshot/locale/us/markets/stocks/tickers?tickers=A,B` | 15 s | `lastTrade.p` → `min.c` → `day.c` → `prevDay.c`, skipping 0 and missing | `prevDay.c` |
| `eod` | Snapshot returns `403` (the free Basic plan) | `GET /v2/aggs/grouped/locale/us/market/stocks/{date}` | 1 h | Latest trading day's close | The trading day before |

The switch happens once: a `403` on a snapshot moves the source to `eod` permanently. In `eod` mode prices change once a day. The simulator is the recommended choice for a live-looking demo.

### 7.2 Error policy

`_poll_once()` never raises; it returns the delay until the next poll.

| Outcome | Next poll |
|---|---|
| Success | 15 s (snapshot) or 1 h (eod); the backoff resets |
| `403` in snapshot mode | Switch to `eod`; wait `eod_call_gap` (12 s) |
| `401`, or `403` in eod mode | 300 s; logged as an error, without the key |
| `429` | 2 × base, doubling up to 300 s (base: 15 s in snapshot mode, 60 s in eod mode) |
| `5xx`, timeout, connection error, bad JSON | Base delay |

Last good prices always stay in the cache.

### 7.3 End-of-day walk (free plan: 5 calls/min)

Each refresh walks back from today, one Grouped Daily call per **weekday**. Weekends are skipped without a call. Calls are 12 s apart, including the first one after the `403`. The walk stops at the trading day already loaded, so an hourly refresh usually costs one call, and none at weekends. It gives up after 10 calendar days. Days with published closes are kept across a `429`, so a retry never repeats a call that worked. Weekday holidays cost one call each. A ticker unknown to Massive stays `null`.

Plan facts (from [archived/MASSIVE_API.md](archived/MASSIVE_API.md)): Basic (free) has no snapshots and end-of-day data only; Starter and Developer have snapshots delayed 15 minutes; Advanced and Business are real time. `tickers=` is case-sensitive, and class shares use a dot (`BRK.B`). Snapshot data is cleared daily, which is why `pick_price` has its fallback chain.

---

## 8. SSE stream

`GET /api/stream/prices` (`stream.py`) returns `text/event-stream` with `Cache-Control: no-cache` and `X-Accel-Buffering: no`.

```
retry: 2000

data: {"prices":[{"ticker":"AAPL","price":190.02,"previous_price":190.0,"reference_price":190.0,"direction":"up","timestamp":"2026-12-14T15:30:00.500Z"}, ...]}

: keep-alive
```

- **The full state is sent immediately on connect**, in the same format as every later event, so reconnecting clients need no special handling.
- **One event per cache change.** Every event carries every priced ticker, sorted by ticker. The stream checks `cache.snapshot()` every 50 ms and sends only when the version has changed. With the simulator that is one event per 0.5 s tick, with no repeats or skips. With Massive it is one event per poll. Removing a ticker also produces an event.
- **Keep-alive:** after 15 s without a change, an SSE comment is sent. `EventSource` ignores it, but it stops proxies from closing an idle connection.
- A ticker with no price yet is absent from events; the frontend shows `—`.
- Disconnects end the generator; Starlette also cancels it.

Browser side: `new EventSource("/api/stream/prices")`, then on each message apply every row to a ring buffer of about 600 points per ticker (PLAN §10).

---

## 9. App wiring and database

`app/main.py`:

```python
@asynccontextmanager
async def lifespan(app):
    init_db()                                  # before any background task (PLAN §7)
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(priced_tickers())       # watchlist ∪ positions
    app.state.price_cache = cache
    app.state.market_source = source
    try:
        yield
    finally:
        await source.stop()
```

Route handlers get the cache and source with `Depends(get_price_cache)` and `Depends(get_market_source)`, both defined in `app/main.py`. `GET /api/health` returns `{"status": "ok"}`.

`app/database/`:

- `DB_PATH` is `/app/db/finally.db` when `/app/db` exists (Docker, with the `finally-data` volume mounted there), otherwise `<repo>/db/finally.db`. The `db/` folder is committed with a `.gitkeep`, and the database files are gitignored.
- `init_db()` creates any missing tables (PLAN §7 schema, with `CHECK` constraints on `trades.side` and `chat_messages.role`) and enables WAL. It seeds the `default` user ($10,000) and the 10-ticker watchlist **only** when the user row is missing, so an emptied watchlist is never re-seeded.
- `connect()` is a context manager that commits on success, rolls back on error and closes the connection. `utc_now_iso()` gives `2026-12-11T15:30:00Z`.
- `get_watchlist_tickers()` and `get_position_tickers()` are what market data needs. Trade, watchlist, portfolio, snapshot and chat writes are for the next milestone.

---

## 10. Using market data from other services

### Keep the priced set equal to watchlist ∪ positions

| Event | Call, **after** the DB transaction commits |
|---|---|
| Startup | `source.start(priced_tickers())` (done in `main.py`) |
| Watchlist add (API or chat) | `await source.add_ticker(ticker)` (the simulator prices it at once) |
| Watchlist remove (API or chat) | `await sync_priced_tickers(source)` (keeps the ticker if it is still held) |
| Sell that closes a position | `await sync_priced_tickers(source)` |
| Reset | `await sync_priced_tickers(source)` |
| Buy | Nothing: a buy needs a cached price, so the ticker is already priced |

### Read prices

```python
# Trade (PLAN §8): reject with 400 if there is no price; fill at the price the user saw
entry = cache.get(ticker)
if entry is None:
    raise TradeRejected(f"No price available for {ticker}")
fill_price = round(entry.price, 2)

# GET /api/watchlist item
{"ticker": t, "price": round(e.price, 2) if e else None,
 "previous_price": round(e.previous_price, 2) if e else None,
 "reference_price": round(e.reference_price, 2) if e else None}

# Portfolio valuation: None while there is no price
price = cache.get_price(ticker)

# Chat context
f"{t}: ${e.price:.2f} ({e.change_percent:+.2f}% today)" if e else f"{t}: no price yet"
```

A suggestion for the portfolio agent: value a position with no cached price at its `avg_cost` in snapshots, so total value does not dip while Massive's first poll is pending.

---

## 11. Terminal demo

```bash
cd backend
uv run market-demo                         # default watchlist, runs until Ctrl+C
uv run market-demo AAPL NVDA brk.b -s 30   # chosen tickers, stop after 30 s
uv run market-demo --event-probability 0.02 --width 60 --time-scale 30
```

It shows:

- **A header:** the source, the number of tickers, updates and events, and elapsed time, in the FinAlly colours.
- **A ticker table:**
  - the price, bold green or red on an up or down tick
  - a coloured **▲ / ▼ / •** arrow
  - the change on the day
  - a **live sparkline** of the last 40 ticks (`▁▂▃▄▅▆▇█`, green if rising over the window, red if falling)
  - the session low and high
- **An event log** (newest first, last 10):
  - ⚡ **jumps** of 1.5 % or more in one tick (the simulator's 2-5 % events)
  - the first time a ticker **crosses each whole-percent level** on the day (each level is reported once, so a price hovering at +1 % does not flood the log)
  - tickers **added** or **removed**

The demo uses Massive when `MASSIVE_API_KEY` is set, exactly like the app. Otherwise it runs the simulator with a 4× higher event rate (0.002), so jumps appear within a minute. Its options:

| Option | Default | Effect |
|---|---|---|
| `tickers...` | the default watchlist | Tickers to price; normalized, so `brk.b` works |
| `-s, --seconds` | forever | Stop after this many seconds |
| `--time-scale` | 10 | Simulator market time per real second |
| `--event-probability` | 0.002 | Simulator chance of a jump per ticker per tick |
| `--width` | 40 | Sparkline width in characters |

`rich` is a dev dependency, which `uv run` installs by default. The production image (`uv sync --no-dev`) does not need it.

---

## 12. Testing

```bash
cd backend
uv run pytest                    # everything
uv run pytest tests/market -q    # market data only
uv run pytest --cov=app          # coverage (96 %)
uv run ruff check . && uv run ruff format --check .
```

| File | Tests | Covers |
|---|---|---|
| `market/test_models_cache_tickers.py` | 8 | Direction, change %, wire format, UTC timestamps, cache version, snapshot copy, ticker validation |
| `market/test_simulator.py` | 14 | Seeds, GBM statistics, sector correlation, events, positivity, add/remove/re-add, the tick loop surviving errors, demo time scale |
| `market/test_massive.py` | 18 | Parsing, snapshot polling, error policy and backoff, eod switch, weekend and holiday walks, the lookback limit, call spacing, keeping progress across a 429, in-flight removal |
| `market/test_contract.py` | 4 × 2 sources | The interface contract, including restart after stop |
| `market/test_stream.py` | 7 (10 with parameters) | Factory, event format, one event per change, keep-alive, route headers |
| `market/test_demo.py` | 14 | Sparklines, arrows, event detection without flapping, rendering, arguments, a real 1.3 s run |
| `test_database.py` | 8 | Schema, seed once, idempotent init, rollback, constraints, path |
| `test_app.py` | 6 | Lifespan start and stop, health, SSE end to end through the app, held tickers priced at startup, `sync_priced_tickers` |

Techniques used:

- Fixed seeds make simulator runs repeatable.
- `httpx.MockTransport` replaces the network, and `today=` replaces the clock.
- Massive unit tests drive `_poll_once()` directly instead of starting the loop.
- `tests/asgi.py` drives the endless SSE response in-process. Note that `httpx.ASGITransport` buffers whole bodies, so it hangs on SSE; do not use it for streams.

---

## 13. Tuning knobs

None of these are environment variables; PLAN §5 keeps configuration to three variables.

| Knob | Where | Default |
|---|---|---|
| `update_interval` | `SimulatorDataSource` | 0.5 s |
| `time_scale` | `SimulatorDataSource` | `DEMO_TIME_SCALE` = 10 |
| `event_probability` | `SimulatorDataSource` / `GBMSimulator` | 0.0005 |
| `sigma`, `mu`, `sector` | `SEED_PRICES` in `seeds.py` | per ticker |
| Sector betas | `SECTORS` in `seeds.py` | 0.5 / 0.6 |
| `poll_interval` | `MassiveDataSource` | 15 s (2-5 s on real-time plans) |
| `eod_refresh` / `eod_call_gap` / `error_retry` / `max_backoff` | `MassiveDataSource` | 3600 / 12 / 60 / 300 s |
| `POLL_SECONDS` / `KEEPALIVE_SECONDS` | `stream.py` | 0.05 / 15 s |

---

## 14. Decisions and history

| Decision | Why |
|---|---|
| `httpx` directly, not the official `massive` client | The official client is synchronous, and the code needs the HTTP status codes (403 vs 429) |
| Factor model, not a Cholesky matrix | Tickers can be added and removed at runtime without rebuilding anything |
| SHA-256 seeds, not `hash()` | `hash()` is randomized per process |
| Full precision in the cache, rounded on output | Rounding every tick would make low-volatility stocks stick |
| Version-driven SSE | Exactly one event per tick, and nothing resent while Massive data is unchanged |
| `/app/db` vs `<repo>/db` chosen by whether the folder exists | Works in Docker and in a checkout without a fourth environment variable |
| No `backend/.python-version` | With pyenv shims and no pyenv 3.12, it made `python3` hang in `backend/`; `requires-python` plus test runs cover 3.12 |
| `rich` only in the dev group | The production image stays small |

Timeline:

1. API research ([archived/MASSIVE_API.md](archived/MASSIVE_API.md)), then the interface and simulator designs.
2. A consolidated design ([archived/MARKET_DATA_DESIGN.md](archived/MARKET_DATA_DESIGN.md)), implemented verbatim (PR #5).
3. The review ([archived/MARKET_DATA_REVIEW.md](archived/MARKET_DATA_REVIEW.md), PR #6) and every fix (PR #7). §18 of the design lists exactly what changed.
4. This summary and the terminal demo.

---

## 15. Archived documents

Kept for background in [archived/](archived/). They describe earlier states of the design, and their code blocks are **not** current.

| Document | Contents |
|---|---|
| [MARKET_DATA_DESIGN.md](archived/MARKET_DATA_DESIGN.md) | The full original design with complete code, worked examples and §18 (changes after review) |
| [MARKET_DATA_REVIEW.md](archived/MARKET_DATA_REVIEW.md) | The code review, its findings and their resolution |
| [MARKET_INTERFACE.md](archived/MARKET_INTERFACE.md) | Early reasoning behind the interface and cache |
| [MARKET_SIMULATOR.md](archived/MARKET_SIMULATOR.md) | The derivations of the GBM, time scale and factor model |
| [MASSIVE_API.md](archived/MASSIVE_API.md) | Massive endpoints, plans, limits and response fields, with sources |
| [REVIEW.md](archived/REVIEW.md) | An earlier review of the repository tooling (independent-reviewer hook, README). The hook writes a new `planning/REVIEW.md` when it runs |

---

## 16. Next steps for other agents

- **Portfolio / watchlist / trade API:** use §10. Call `sync_priced_tickers` after committed removals, closing sells and reset. Map `InvalidTickerError` to `422` and a missing price to `400`.
- **Frontend:** consume §8; flash on a change in the displayed price; show `—` for tickers with no price; drive the status dot from `EventSource` `onopen` and `onerror`.
- **Packaging:** the Dockerfile `CMD` must use `--workers 1` and run from `/app`; create `/app/db`; use `uv sync --frozen --no-dev`.
- **E2E:** with the simulator, every default ticker has a price within 2 s, and an added ticker is priced at once.
