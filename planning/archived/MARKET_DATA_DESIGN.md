# Market Data Backend: Detailed Design

The implementation-ready design of FinAlly's market data backend: the unified API, the price cache, the GBM simulator, the Massive REST client, the SSE stream and their tests. Every code block that starts with a `# backend/...` path is a complete file, and an agent can copy it as is.

This document brings together and supersedes the code in three earlier documents, which stay as background reading:

- [MARKET_INTERFACE.md](MARKET_INTERFACE.md): reasoning behind the interface and cache
- [MARKET_SIMULATOR.md](MARKET_SIMULATOR.md): the maths of the simulator (GBM, time scale, factor model)
- [MASSIVE_API.md](MASSIVE_API.md): Massive endpoints, plans, limits and response fields

Requirements come from [PLAN.md](../PLAN.md) §6 (market data), §8 (errors and trade rules) and §12 (testing). §17 lists what changed from the earlier documents.

> **Implementation status (2026-12-14):** the code in `backend/` now differs from the code blocks below in the ways listed in §18, following [MARKET_DATA_REVIEW.md](MARKET_DATA_REVIEW.md). Where they differ, the code in `backend/` is authoritative.

---

## Contents

1. [Requirements](#1-requirements)
2. [Architecture](#2-architecture)
3. [Module layout and dependencies](#3-module-layout-and-dependencies)
4. [Data model: `PriceUpdate`](#4-data-model-priceupdate)
5. [Ticker normalization](#5-ticker-normalization)
6. [`PriceCache`](#6-pricecache)
7. [The unified interface: `MarketDataSource`](#7-the-unified-interface-marketdatasource)
8. [Factory](#8-factory)
9. [Simulator: seeds and parameters](#9-simulator-seeds-and-parameters)
10. [Simulator: `GBMSimulator` and `SimulatorDataSource`](#10-simulator-gbmsimulator-and-simulatordatasource)
11. [Massive: `MassiveDataSource`](#11-massive-massivedatasource)
12. [SSE stream](#12-sse-stream)
13. [App wiring and usage](#13-app-wiring-and-usage)
14. [Worked examples](#14-worked-examples)
15. [Tests](#15-tests)
16. [Tuning knobs](#16-tuning-knobs)
17. [Changes from the earlier documents](#17-changes-from-the-earlier-documents)

---

## 1. Requirements

| Requirement | Source | Where it is met |
|---|---|---|
| One abstract interface, two implementations, chosen by `MASSIVE_API_KEY` | PLAN §6 | §7, §8 |
| Downstream code (SSE, trades, portfolio, chat) does not know the source | PLAN §6 | Everything reads `PriceCache` (§6) |
| Price the union of watchlist and open positions | PLAN §6 | `sync_priced_tickers` (§13.2) |
| Tickers uppercase, 1-5 letters, optional `.X` class suffix | PLAN §6 | `normalize_ticker` (§5) |
| A ticker with no cached price cannot be traded | PLAN §6, §8 | Trade service checks `cache.get()` (§13.3) |
| Cache holds price, previous price, reference price, timestamp | PLAN §6 | `PriceUpdate` (§4) |
| Daily change % = `(price - reference) / reference * 100` | PLAN §6 | `PriceUpdate.change_percent` |
| Simulator: GBM, per-ticker drift and volatility, ~500 ms, correlated, 2-5% events | PLAN §6 | §9, §10 |
| Simulator: any valid ticker gets a deterministic seed price, priced immediately | PLAN §6 | `params_for` (§9), `add_ticker` (§10) |
| Simulator: `reference_price` = session start price; prices restart from seeds | PLAN §6 | `GBMSimulator._reference`; no persisted state |
| Massive: REST polling, 15 s on free tier, `reference_price` = previous close | PLAN §6 | §11 |
| Massive: a new ticker is `null` until the next successful poll | PLAN §6 | §11 |
| SSE `GET /api/stream/prices`: one event per ~500 ms with all tickers, full state on connect | PLAN §6 | §12 |
| `direction` = `up` / `down` / `flat` from `price` vs `previous_price` | PLAN §6 | `PriceUpdate.direction` |
| Single uvicorn worker, in-process background task | PLAN §6, §11 | §13.1 |
| Unit tests: valid prices, GBM maths, Massive parsing, interface conformance | PLAN §12 | §15 |

---

## 2. Architecture

```
                 startup (lifespan)
                        │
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
                   PriceCache  (in memory, one per process)
                        │ get / get_all (read-only)
     ┌──────────────┬───┴──────────┬──────────────────┬───────────────┐
     ▼              ▼              ▼                  ▼               ▼
 SSE stream    trade service   GET /api/portfolio  GET /api/watchlist  chat context
```

Rules every agent must keep:

1. **Exactly one writer.** Only the active data source calls `cache.update()` and `cache.remove()`.
2. **Readers never call the source for prices.** They read the cache. A missing entry means "no price yet": `null` in API responses, and trades are rejected with `400`.
3. **The app decides which tickers are priced**, not the source. The source never touches the database. It is told through `add_ticker`, `remove_ticker` and `set_tickers`.
4. **One process, one worker, one event loop.** The cache, the source and the SSE streams all live in the uvicorn process (`--workers 1`).
5. **Background tasks never die.** Every error in a polling or tick loop is logged and the loop carries on.

### Lifecycle

```
init_db() ─▶ cache = PriceCache() ─▶ source = create_market_data_source(cache)
         ─▶ await source.start(watchlist ∪ positions)      # simulator: prices cached before this returns
         ─▶ app serves requests (SSE reads cache, routes call add/remove/set_tickers)
         ─▶ shutdown: await source.stop()                  # cancels the task, closes HTTP client
```

---

## 3. Module layout and dependencies

```
backend/
├── pyproject.toml
├── app/
│   ├── main.py                  # lifespan wiring (§13.1)
│   ├── services/
│   │   └── pricing.py           # sync_priced_tickers (§13.2)
│   └── market/
│       ├── __init__.py          # public exports
│       ├── __main__.py          # `uv run python -m app.market` demo (§14.1)
│       ├── models.py            # PriceUpdate
│       ├── tickers.py           # normalize_ticker, InvalidTickerError
│       ├── cache.py             # PriceCache
│       ├── interface.py         # MarketDataSource (abstract base class)
│       ├── factory.py           # create_market_data_source
│       ├── seeds.py             # TickerParams, SEED_PRICES, SECTORS, params_for
│       ├── simulator.py         # GBMSimulator + SimulatorDataSource
│       ├── massive_source.py    # MassiveDataSource
│       └── stream.py            # SSE router: GET /api/stream/prices
└── tests/
    └── market/
        ├── test_models_cache_tickers.py
        ├── test_simulator.py
        ├── test_massive.py
        ├── test_contract.py
        └── test_stream.py
```

The rest of the backend imports only from `app.market`:

```python
# backend/app/market/__init__.py
"""Market data: one interface, two sources (simulator, Massive), one shared price cache."""
from .cache import PriceCache
from .factory import create_market_data_source
from .interface import MarketDataSource
from .models import PriceUpdate
from .tickers import InvalidTickerError, normalize_ticker

__all__ = [
    "InvalidTickerError",
    "MarketDataSource",
    "PriceCache",
    "PriceUpdate",
    "create_market_data_source",
    "normalize_ticker",
]
```

### Dependencies

The simulator uses only the standard library (`random`, `math`, `hashlib`); no NumPy. The Massive client uses `httpx` directly rather than the official `massive` package: `httpx` is async, so it never blocks the event loop, and it exposes status codes, which the `403`/`429` handling needs.

```toml
# Excerpt of backend/pyproject.toml (market data needs only these)
[project]
requires-python = ">=3.12"
dependencies = [
    "fastapi>=0.115",
    "uvicorn[standard]>=0.32",
    "httpx>=0.27",
]

[dependency-groups]
dev = [
    "pytest>=8",
    "pytest-asyncio>=0.24",
]

[tool.pytest.ini_options]
asyncio_mode = "auto"
asyncio_default_fixture_loop_scope = "function"
testpaths = ["tests"]
```

```bash
cd backend
uv add fastapi "uvicorn[standard]" httpx
uv add --dev pytest pytest-asyncio
```

---

## 4. Data model: `PriceUpdate`

One immutable record per ticker. It holds exactly what PLAN §6 asks the cache to keep, and serializes to the SSE wire format.

```python
# backend/app/market/models.py
"""The price record stored in the cache and sent over SSE."""
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

Direction = Literal["up", "down", "flat"]


@dataclass(frozen=True, slots=True)
class PriceUpdate:
    ticker: str
    price: float  # full precision; rounded only on output
    previous_price: float  # price before this update (equals price on the first update)
    reference_price: float  # session start (simulator) or previous close (Massive)
    timestamp: datetime  # timezone-aware, UTC

    @property
    def direction(self) -> Direction:
        if self.price > self.previous_price:
            return "up"
        if self.price < self.previous_price:
            return "down"
        return "flat"

    @property
    def change_percent(self) -> float:
        """Daily change %: (price - reference) / reference * 100."""
        if self.reference_price == 0:
            return 0.0
        return (self.price - self.reference_price) / self.reference_price * 100

    def to_dict(self) -> dict:
        """The SSE wire format of PLAN.md §6."""
        return {
            "ticker": self.ticker,
            "price": round(self.price, 2),
            "previous_price": round(self.previous_price, 2),
            "reference_price": round(self.reference_price, 2),
            "direction": self.direction,
            "timestamp": format_timestamp(self.timestamp),
        }


def format_timestamp(ts: datetime) -> str:
    """ISO 8601 UTC with milliseconds and a Z suffix: 2026-12-11T15:30:00.500Z."""
    return ts.isoformat(timespec="milliseconds").replace("+00:00", "Z")
```

Design decisions:

- **Full precision inside, 2 decimals outside.** Rounding to cents on every tick would make low-volatility stocks stick at one value. Rounding happens in `to_dict()`.
- **`direction` is derived, not stored**, from the unrounded prices. A tick can therefore be `"up"` while both rounded prices show the same cents. The frontend flashes only when the displayed price differs from the last one received (PLAN §10), so this never causes a false flash.
- **Trades fill at `round(entry.price, 2)`**, the price the user saw.
- `change_percent` is not part of the SSE payload (PLAN §6 does not list it). The frontend computes it from `price` and `reference_price`; the backend uses the property for chat context.

---

## 5. Ticker normalization

One function used by the watchlist API, the trade API, the chat executor and both sources.

```python
# backend/app/market/tickers.py
"""Ticker validation shared by every entry point."""
import re

_TICKER_RE = re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")


class InvalidTickerError(ValueError):
    """Raised for a malformed ticker. The API layer maps it to HTTP 422."""


def normalize_ticker(raw: str) -> str:
    """Strip, uppercase and validate: 1-5 letters, optional class suffix (BRK.B)."""
    if not isinstance(raw, str):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    ticker = raw.strip().upper()
    if not _TICKER_RE.fullmatch(ticker):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    return ticker
```

| Input | Result |
|---|---|
| `"aapl "` | `"AAPL"` |
| `"brk.b"` | `"BRK.B"` |
| `""`, `"TOOLONG"`, `"AB1"`, `"A.BCD"`, `"$AAPL"` | `InvalidTickerError` → `422` |

Sources assume their input is already normalized; only the API and chat layers call `normalize_ticker`.

---

## 6. `PriceCache`

```python
# backend/app/market/cache.py
"""In-memory latest price per ticker. One writer (the data source), many readers."""
import threading
from datetime import datetime, timezone

from .models import PriceUpdate


class PriceCache:
    def __init__(self) -> None:
        self._prices: dict[str, PriceUpdate] = {}
        self._lock = threading.Lock()
        self._version = 0

    def update(
        self,
        ticker: str,
        price: float,
        reference_price: float,
        timestamp: datetime | None = None,
    ) -> PriceUpdate:
        """Record a new price. previous_price is taken from the entry being replaced."""
        with self._lock:
            old = self._prices.get(ticker)
            entry = PriceUpdate(
                ticker=ticker,
                price=float(price),
                previous_price=old.price if old else float(price),
                reference_price=float(reference_price),
                timestamp=timestamp or datetime.now(timezone.utc),
            )
            self._prices[ticker] = entry
            self._version += 1
            return entry

    def get(self, ticker: str) -> PriceUpdate | None:
        with self._lock:
            return self._prices.get(ticker)

    def get_price(self, ticker: str) -> float | None:
        entry = self.get(ticker)
        return entry.price if entry else None

    def get_all(self) -> dict[str, PriceUpdate]:
        """A snapshot copy, safe to iterate while the source keeps writing."""
        with self._lock:
            return dict(self._prices)

    def remove(self, ticker: str) -> None:
        with self._lock:
            if self._prices.pop(ticker, None) is not None:
                self._version += 1

    def clear(self) -> None:
        with self._lock:
            self._prices.clear()
            self._version += 1

    @property
    def version(self) -> int:
        """Increments on every change; lets a reader skip work when nothing changed."""
        with self._lock:
            return self._version

    def __len__(self) -> int:
        with self._lock:
            return len(self._prices)

    def __contains__(self, ticker: object) -> bool:
        with self._lock:
            return ticker in self._prices
```

- `PriceUpdate` is frozen, so returning entries to readers is safe without copying.
- Everything runs on the event loop today; the lock is cheap insurance for any future `asyncio.to_thread` caller.
- On the first update for a ticker, `previous_price == price`, so `direction == "flat"` and nothing flashes on page load.
- For Massive, a poll that returns an unchanged price produces `direction == "flat"`.

---

## 7. The unified interface: `MarketDataSource`

```python
# backend/app/market/interface.py
"""The abstract market data source. Both implementations pass the same contract tests."""
from abc import ABC, abstractmethod
from collections.abc import Iterable

from .cache import PriceCache


class MarketDataSource(ABC):
    """Produces prices for a set of tickers and writes them to a PriceCache.

    Lifecycle: start() once at app startup, stop() once at shutdown. The ticker set
    can change at any time in between. Tickers passed in are already normalized.
    """

    name: str = "abstract"

    def __init__(self, cache: PriceCache) -> None:
        self.cache = cache

    @abstractmethod
    async def start(self, tickers: Iterable[str]) -> None:
        """Begin producing prices for `tickers` in a background task. Returns promptly."""

    @abstractmethod
    async def stop(self) -> None:
        """Cancel the background task, wait for it and release resources. Safe to call twice."""

    @abstractmethod
    async def add_ticker(self, ticker: str) -> None:
        """Start pricing a ticker. No-op if it is already priced.

        Simulator: the ticker is in the cache before this returns.
        Massive: the price stays None until the next successful poll.
        """

    @abstractmethod
    async def remove_ticker(self, ticker: str) -> None:
        """Stop pricing a ticker and drop it from the cache. No-op if it is not priced."""

    @abstractmethod
    def get_tickers(self) -> set[str]:
        """A copy of the tickers currently being priced."""

    async def set_tickers(self, tickers: Iterable[str]) -> None:
        """Make the priced set exactly `tickers` (used after watchlist removal, sells and reset)."""
        wanted = set(tickers)
        current = self.get_tickers()
        for ticker in sorted(current - wanted):
            await self.remove_ticker(ticker)
        for ticker in sorted(wanted - current):
            await self.add_ticker(ticker)
```

### Contract

Both implementations must satisfy these, and §15.4 tests them against both:

1. After `start(tickers)`, every ticker eventually has a cache entry (except tickers Massive does not know).
2. `add_ticker` on a new ticker makes it priced; on a known ticker it changes nothing.
3. `remove_ticker` removes the cache entry immediately, so a stale price can never be traded, and later ticks or polls never bring it back.
4. `get_tickers()` returns a copy reflecting adds and removes.
5. An error inside the background task is logged and never ends the task.
6. `stop()` leaves no running task and is idempotent.

### Method behaviour by source

| Method | `SimulatorDataSource` | `MassiveDataSource` |
|---|---|---|
| `start` | Prices every ticker synchronously, then starts the tick loop | Starts the poll loop; first poll is immediate |
| `add_ticker` | Priced before returning (seed price, or last price if re-added) | Priced at the next poll; immediately in end-of-day mode if data is loaded |
| `remove_ticker` | Removed from simulation and cache | Removed from the poll set and cache; an in-flight response ignores it |
| `stop` | Cancels the tick task | Cancels the poll task and closes the HTTP client |

---

## 8. Factory

```python
# backend/app/market/factory.py
"""Choose the market data source from the environment (PLAN.md §5)."""
import logging
import os

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)


def create_market_data_source(cache: PriceCache) -> MarketDataSource:
    """Massive if MASSIVE_API_KEY is set and non-blank, otherwise the simulator."""
    api_key = os.environ.get("MASSIVE_API_KEY", "").strip()
    if api_key:
        from .massive_source import MassiveDataSource

        log.info("Market data source: Massive REST API")
        return MassiveDataSource(cache, api_key=api_key)

    from .simulator import SimulatorDataSource

    log.info("Market data source: built-in simulator")
    return SimulatorDataSource(cache)
```

- An empty or whitespace-only key counts as unset.
- The key itself is never logged.
- The imports are lazy, so the simulator path never imports `httpx`.

---

## 9. Simulator: seeds and parameters

```python
# backend/app/market/seeds.py
"""Seed prices and GBM parameters. Unknown tickers get parameters derived from their symbol."""
import hashlib
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TickerParams:
    seed_price: float
    sigma: float  # annual volatility, e.g. 0.25 = 25%
    mu: float = 0.05  # annual drift, e.g. 0.05 = +5% a year
    sector: str = "other"


SEED_PRICES: dict[str, TickerParams] = {
    "AAPL": TickerParams(190.00, 0.25, sector="tech"),
    "GOOGL": TickerParams(175.00, 0.28, sector="tech"),
    "MSFT": TickerParams(420.00, 0.22, sector="tech"),
    "AMZN": TickerParams(185.00, 0.30, sector="tech"),
    "NVDA": TickerParams(140.00, 0.50, sector="tech"),
    "META": TickerParams(580.00, 0.35, sector="tech"),
    "NFLX": TickerParams(110.00, 0.35, sector="tech"),
    "TSLA": TickerParams(250.00, 0.55, sector="auto"),
    "JPM": TickerParams(220.00, 0.20, sector="finance"),
    "V": TickerParams(290.00, 0.18, sector="finance"),
}

# Factor loadings per sector: (beta_market, beta_sector). beta_m² + beta_s² must be <= 1.
SECTORS: dict[str, tuple[float, float]] = {
    "tech": (0.5, 0.6),
    "finance": (0.5, 0.6),
    "auto": (0.5, 0.6),
    "other": (0.5, 0.0),
}

_MIN_PRICE, _MAX_PRICE = 10.0, 500.0
_MIN_SIGMA, _MAX_SIGMA = 0.20, 0.60


def _unit(digest: bytes, offset: int) -> float:
    """A float in [0, 1) from 8 bytes of a digest."""
    return int.from_bytes(digest[offset : offset + 8], "big") / 2**64


def params_for(ticker: str) -> TickerParams:
    """Known tickers use the table; any other ticker gets parameters derived from its symbol."""
    if ticker in SEED_PRICES:
        return SEED_PRICES[ticker]
    digest = hashlib.sha256(ticker.encode()).digest()
    # Log-uniform between $10 and $500, so cheap and expensive stocks are equally likely
    price = _MIN_PRICE * (_MAX_PRICE / _MIN_PRICE) ** _unit(digest, 0)
    sigma = _MIN_SIGMA + (_MAX_SIGMA - _MIN_SIGMA) * _unit(digest, 8)
    return TickerParams(seed_price=round(price, 2), sigma=round(sigma, 2))
```

- **Deterministic across restarts and machines** because it hashes with SHA-256. Python's built-in `hash()` must not be used: it is randomized per process.
- The default watchlist (PLAN §7) is fully covered by the table. Seed prices only need to look plausible; tests must not depend on exact values except through `params_for`.

---

## 10. Simulator: `GBMSimulator` and `SimulatorDataSource`

### 10.1 The maths in brief

Each tick every price moves by geometric Brownian motion:

```
S(t+Δt) = S(t) · exp( (μ − σ²/2)·Δt + σ·√Δt·Z )
```

- `Δt` is in years of **trading** time: a year is 252 × 6.5 h = 5,896,800 s, so a 0.5 s tick is `Δt ≈ 8.48e-8`. AAPL (σ = 0.25, ~$190) then moves about 1-2 cents a tick and about 0.6% an hour, like a real market. `time_scale` multiplies `Δt` for a livelier demo.
- **Correlation** comes from a factor model, not a Cholesky matrix, so tickers can be added and removed at runtime without recomputing anything:

  ```
  Z_i = β_m·M + β_s·F_sector(i) + √(1 − β_m² − β_s²)·ε_i
  ```

  Each `Z_i` is exactly standard normal. Same-sector correlation is `β_m² + β_s² = 0.61`; cross-sector is `β_m² = 0.25`.
- **Events:** each ticker has a `0.0005` chance per tick of a jump of 2-5%, up or down. With 10 tickers at 2 ticks a second, that is one event about every 100 s somewhere on the watchlist.

See [MARKET_SIMULATOR.md](MARKET_SIMULATOR.md) §3-§5 for the derivations.

### 10.2 Code

`GBMSimulator` is pure, synchronous maths with no clock or I/O, so it is tested without `asyncio`. `SimulatorDataSource` is the thin async adapter that implements the interface.

```python
# backend/app/market/simulator.py
"""Default market data source: correlated GBM prices with random events."""
import asyncio
import logging
import math
import random
from collections.abc import Iterable
from datetime import datetime, timezone

from .cache import PriceCache
from .interface import MarketDataSource
from .seeds import SECTORS, TickerParams, params_for

log = logging.getLogger(__name__)

TRADING_SECONDS_PER_YEAR = 252 * 6.5 * 3600
MIN_PRICE = 0.01


class GBMSimulator:
    """Correlated GBM prices with random jumps. Pure and synchronous: no I/O, no clock."""

    def __init__(
        self,
        tick_seconds: float = 0.5,
        time_scale: float = 1.0,
        event_probability: float = 0.0005,
        event_range: tuple[float, float] = (0.02, 0.05),
        seed: int | None = None,
    ) -> None:
        self._dt = tick_seconds * time_scale / TRADING_SECONDS_PER_YEAR
        self._event_probability = event_probability
        self._event_range = event_range
        self._rng = random.Random(seed)
        self._params: dict[str, TickerParams] = {}
        self._prices: dict[str, float] = {}
        self._reference: dict[str, float] = {}  # session-start price, kept after removal
        self._last_seen: dict[str, float] = {}  # last price of removed tickers

    # --- ticker set -------------------------------------------------------

    def add(self, ticker: str, params: TickerParams | None = None) -> float:
        """Start simulating a ticker and return its price. Re-adding resumes where it left off."""
        if ticker not in self._prices:
            params = params or params_for(ticker)
            self._params[ticker] = params
            self._reference.setdefault(ticker, params.seed_price)
            self._prices[ticker] = self._last_seen.get(ticker, params.seed_price)
        return self._prices[ticker]

    def remove(self, ticker: str) -> None:
        if ticker in self._prices:
            self._last_seen[ticker] = self._prices.pop(ticker)
            del self._params[ticker]

    @property
    def tickers(self) -> set[str]:
        return set(self._prices)

    def price(self, ticker: str) -> float:
        return self._prices[ticker]

    def reference_price(self, ticker: str) -> float:
        return self._reference[ticker]

    # --- one tick ---------------------------------------------------------

    def step(self) -> dict[str, float]:
        """Advance every ticker by one tick and return the new prices."""
        sqrt_dt = math.sqrt(self._dt)
        market = self._rng.gauss(0.0, 1.0)
        sector_shocks: dict[str, float] = {}

        for ticker, params in self._params.items():
            beta_m, beta_s = SECTORS.get(params.sector, SECTORS["other"])
            if params.sector not in sector_shocks:
                sector_shocks[params.sector] = self._rng.gauss(0.0, 1.0)
            idio = self._rng.gauss(0.0, 1.0)
            z = (
                beta_m * market
                + beta_s * sector_shocks[params.sector]
                + math.sqrt(1.0 - beta_m**2 - beta_s**2) * idio
            )

            drift = (params.mu - 0.5 * params.sigma**2) * self._dt
            price = self._prices[ticker] * math.exp(drift + params.sigma * sqrt_dt * z)

            if self._rng.random() < self._event_probability:
                size = self._rng.uniform(*self._event_range)
                sign = 1 if self._rng.random() < 0.5 else -1
                price *= 1 + sign * size
                log.debug("Event on %s: %+.1f%%", ticker, sign * size * 100)

            self._prices[ticker] = max(price, MIN_PRICE)

        return dict(self._prices)


class SimulatorDataSource(MarketDataSource):
    """Runs GBMSimulator.step() every update_interval seconds and writes to the cache."""

    name = "simulator"

    def __init__(
        self,
        cache: PriceCache,
        update_interval: float = 0.5,
        time_scale: float = 1.0,
        event_probability: float = 0.0005,
        seed: int | None = None,
    ) -> None:
        super().__init__(cache)
        self._interval = update_interval
        # Δt stays tied to 0.5 s of market time even when tests tick faster
        self._sim = GBMSimulator(
            tick_seconds=0.5,
            time_scale=time_scale,
            event_probability=event_probability,
            seed=seed,
        )
        self._task: asyncio.Task | None = None

    async def start(self, tickers: Iterable[str]) -> None:
        for ticker in tickers:
            self._write(ticker, self._sim.add(ticker))  # priced before the first tick
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="market-simulator")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def add_ticker(self, ticker: str) -> None:
        if ticker not in self._sim.tickers:
            self._write(ticker, self._sim.add(ticker))  # PLAN.md: priced immediately

    async def remove_ticker(self, ticker: str) -> None:
        self._sim.remove(ticker)
        self.cache.remove(ticker)

    def get_tickers(self) -> set[str]:
        return self._sim.tickers

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(self._interval)
            try:
                now = datetime.now(timezone.utc)
                for ticker, price in self._sim.step().items():
                    self._write(ticker, price, now)
            except Exception:  # never let the task die
                log.exception("Simulator tick failed")

    def _write(self, ticker: str, price: float, ts: datetime | None = None) -> None:
        self.cache.update(ticker, price, self._sim.reference_price(ticker), ts)
```

Notes:

- **No locking needed.** `step()` and the cache writes run between `await`s on one event loop, so `add_ticker`/`remove_ticker` can never interleave with a half-finished tick.
- **Re-adding a ticker** resumes from its last simulated price and keeps its original `reference_price`, so the daily change stays meaningful within the session.
- **One timestamp per tick** for every ticker, matching the "one event per tick" SSE model.
- **Restart behaviour:** nothing is persisted, so after a backend restart prices start again from their seeds while positions persist. Unrealized P&L can jump; PLAN §6 accepts this.
- `seed=None` in the app, so each run differs; tests pass a seed for repeatable sequences.

---

## 11. Massive: `MassiveDataSource`

Polls the Massive REST API (see [MASSIVE_API.md](MASSIVE_API.md)) and writes to the cache.

### 11.1 Modes

The free plan cannot call snapshots, so the source picks its mode automatically from the first response:

| Mode | Used when | Endpoint | Interval | `price` | `reference_price` |
|---|---|---|---|---|---|
| `snapshot` | Plan has snapshots (Starter and above) | `GET /v2/snapshot/locale/us/markets/stocks/tickers?tickers=A,B` | `poll_interval` (15 s) | `lastTrade.p` → `min.c` → `day.c` → `prevDay.c`, skipping `0` and missing | `prevDay.c` |
| `eod` | Snapshot returns `403` (Basic, free) | `GET /v2/aggs/grouped/locale/us/market/stocks/{date}` | `eod_refresh` (1 h) | Latest trading day's close | Close of the trading day before |

```
             start
               │
               ▼
        ┌─────────────┐   403   ┌─────────────┐
        │  snapshot   │ ──────▶ │     eod     │  (never goes back: the plan does not change at runtime)
        │ every 15 s  │         │ every 1 h   │
        └─────────────┘         └─────────────┘
```

In `eod` mode prices do not move during the day, as PLAN §6 warns. Hourly refresh picks up the new close after the market day ends while costing at most a few calls an hour.

### 11.2 Error policy

`_poll_once()` performs one poll and returns how long to wait before the next. It never raises, so the loop can never die.

| Outcome | Next delay | Notes |
|---|---|---|
| Success | `poll_interval` (snapshot) or `eod_refresh` (eod) | Resets the backoff |
| `403` in snapshot mode | `0` | Switches to `eod` and polls straight away |
| `401`, or `403` in eod mode | `max_backoff` (300 s) | Key rejected or plan lacks Grouped Daily; logged as an error without the key |
| `429` | Doubles from `2 × base`, capped at `max_backoff` | `base` = `poll_interval` (snapshot) or `error_retry` (eod) |
| `5xx`, other status | `base` | Last good prices stay in the cache |
| Timeout, connection error, malformed JSON | `base` | Same |

Last good prices always stay in the cache, so the SSE stream keeps sending them and trades keep working.

### 11.3 End-of-day refresh, without wasting calls

The source remembers the last trading day it loaded (`_EodData`). A refresh walks back from today, one Grouped Daily call per weekday (Saturdays and Sundays are skipped without a call), and stops at the first trading day it already knows:

- **Startup on a Monday morning:** Monday (empty, not published yet), Friday (closes), Thursday (previous closes) → 3 calls, spaced `eod_call_gap` = 12 s apart to stay under 5 calls/min, so prices appear after about 25 s.
- **Hourly refresh, no new data:** today (empty) → the previous weekday is the known day, nothing more to fetch → 1 call. On a weekend: 0 calls.
- **Refresh after a new close:** today (closes) → the previous trading day is known → 1 call, and that day's closes become the reference.
- **Market holidays** that fall on weekdays (such as 25 December) return no results and cost one call each.

A walk gives up after `MAX_LOOKBACK_DAYS` = 10 calendar days, which covers weekends and the longest market holidays.

### 11.4 Code

```python
# backend/app/market/massive_source.py
"""Massive (formerly Polygon.io) REST poller. Used when MASSIVE_API_KEY is set."""
import asyncio
import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

import httpx

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)

BASE_URL = "https://api.massive.com"
SNAPSHOT_PATH = "/v2/snapshot/locale/us/markets/stocks/tickers"
GROUPED_PATH = "/v2/aggs/grouped/locale/us/market/stocks/{day}"
MAX_LOOKBACK_DAYS = 10
EOD_CLOSE_UTC = time(21, 0)  # 4 PM New York in winter; an approximate close time is enough

Mode = Literal["snapshot", "eod"]


@dataclass(frozen=True, slots=True)
class _EodData:
    day: date  # latest trading day loaded
    closes: dict[str, float]  # that day's close per ticker
    prev_closes: dict[str, float]  # the trading day before

    @property
    def timestamp(self) -> datetime:
        return datetime.combine(self.day, EOD_CLOSE_UTC, tzinfo=timezone.utc)


def _ns_to_datetime(ns: int | None) -> datetime:
    """Massive snapshot times are Unix nanoseconds; 0 or missing means 'now'."""
    if not ns:
        return datetime.now(timezone.utc)
    return datetime.fromtimestamp(ns / 1e9, tz=timezone.utc)


def pick_price(item: dict) -> float | None:
    """Best current price from a snapshot item, skipping fields emptied by the daily reset."""
    for value in (
        (item.get("lastTrade") or {}).get("p"),
        (item.get("min") or {}).get("c"),
        (item.get("day") or {}).get("c"),
        (item.get("prevDay") or {}).get("c"),
    ):
        if value:
            return float(value)
    return None


def parse_snapshot(payload: dict) -> list[tuple[str, float, float, datetime]]:
    """(ticker, price, reference_price, timestamp) for each priceable item of a snapshot response."""
    rows = []
    for item in payload.get("tickers") or []:
        ticker = item.get("ticker")
        price = pick_price(item)
        if not ticker or price is None:
            continue
        reference = (item.get("prevDay") or {}).get("c") or price
        ts = _ns_to_datetime((item.get("lastTrade") or {}).get("t") or item.get("updated"))
        rows.append((ticker, price, float(reference), ts))
    return rows


def parse_grouped_daily(payload: dict) -> dict[str, float]:
    """Close per ticker from a Grouped Daily response. Empty on weekends and holidays."""
    return {
        bar["T"]: float(bar["c"])
        for bar in payload.get("results") or []
        if bar.get("T") and bar.get("c")
    }


class MassiveDataSource(MarketDataSource):
    name = "massive"

    def __init__(
        self,
        cache: PriceCache,
        api_key: str,
        poll_interval: float = 15.0,
        eod_refresh: float = 3600.0,
        eod_call_gap: float = 12.0,
        error_retry: float = 60.0,
        max_backoff: float = 300.0,
        transport: httpx.AsyncBaseTransport | None = None,  # tests pass httpx.MockTransport
        today: Callable[[], date] | None = None,  # tests pass a fixed date
    ) -> None:
        super().__init__(cache)
        self._tickers: set[str] = set()
        self._poll_interval = poll_interval
        self._eod_refresh = eod_refresh
        self._eod_call_gap = eod_call_gap
        self._error_retry = error_retry
        self._max_backoff = max_backoff
        self._today = today or (lambda: datetime.now(timezone.utc).date())
        self._mode: Mode = "snapshot"
        self._eod: _EodData | None = None
        self._backoff = 0.0
        self._task: asyncio.Task | None = None
        self._client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={"Authorization": f"Bearer {api_key}"},  # header keeps the key out of URLs
            timeout=10.0,
            transport=transport,
        )

    @property
    def mode(self) -> Mode:
        return self._mode

    # --- interface --------------------------------------------------------

    async def start(self, tickers: Iterable[str]) -> None:
        self._tickers = set(tickers)
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="massive-poller")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        await self._client.aclose()

    async def add_ticker(self, ticker: str) -> None:
        if ticker in self._tickers:
            return
        self._tickers.add(ticker)
        if self._eod is not None:  # eod data covers every US stock: price it now
            self._write_eod(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        self._tickers.discard(ticker)
        self.cache.remove(ticker)

    def get_tickers(self) -> set[str]:
        return set(self._tickers)

    # --- polling loop -----------------------------------------------------

    async def _run(self) -> None:
        delay = 0.0  # first poll is immediate
        while True:
            if delay:
                await asyncio.sleep(delay)
            delay = await self._poll_once()

    async def _poll_once(self) -> float:
        """One poll. Returns seconds until the next one. Never raises except on cancellation."""
        try:
            if self._mode == "snapshot":
                await self._poll_snapshot()
            else:
                await self._refresh_eod()
        except httpx.HTTPStatusError as exc:
            return self._delay_after_status(exc.response.status_code)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("Massive poll failed (%s): %s", type(exc).__name__, exc)
            return self._base_retry()
        except Exception:
            log.exception("Unexpected error in Massive poll")
            return self._base_retry()
        self._backoff = 0.0
        return self._poll_interval if self._mode == "snapshot" else self._eod_refresh

    def _base_retry(self) -> float:
        return self._poll_interval if self._mode == "snapshot" else self._error_retry

    def _delay_after_status(self, status: int) -> float:
        if status == 403 and self._mode == "snapshot":
            log.warning("Massive plan has no snapshot access; switching to end-of-day prices")
            self._mode = "eod"
            return 0.0
        if status in (401, 403):
            log.error("Massive rejected the request (HTTP %s): check MASSIVE_API_KEY and plan", status)
            return self._max_backoff
        if status == 429:
            self._backoff = min(
                self._backoff * 2 if self._backoff else self._base_retry() * 2,
                self._max_backoff,
            )
            log.warning("Massive rate limit hit; next poll in %.0f s", self._backoff)
            return self._backoff
        log.warning("Massive returned HTTP %s; keeping last prices", status)
        return self._base_retry()

    # --- snapshot mode ----------------------------------------------------

    async def _poll_snapshot(self) -> None:
        if not self._tickers:
            return
        resp = await self._client.get(
            SNAPSHOT_PATH, params={"tickers": ",".join(sorted(self._tickers))}
        )
        resp.raise_for_status()
        for ticker, price, reference, ts in parse_snapshot(resp.json()):
            if ticker in self._tickers:  # skip tickers removed while the request was in flight
                self.cache.update(ticker, price, reference, ts)

    # --- end-of-day mode --------------------------------------------------

    async def _refresh_eod(self) -> None:
        """Load the two most recent trading days, reusing the day already loaded."""
        found: list[tuple[date, dict[str, float]]] = []
        day = self._today()
        calls = 0
        for _ in range(MAX_LOOKBACK_DAYS):
            if self._eod is not None and day == self._eod.day:
                if not found:
                    return  # no newer trading day yet: nothing changed
                found.append((day, self._eod.closes))
                break
            if day.weekday() < 5:  # Saturday and Sunday never have data: no call
                if calls:
                    await asyncio.sleep(self._eod_call_gap)  # stay under 5 calls/min on the free plan
                calls += 1
                closes = await self._grouped_daily(day)
                if closes:
                    found.append((day, closes))
                    if len(found) == 2:
                        break
            day -= timedelta(days=1)

        if not found:
            log.warning("Massive returned no end-of-day data for the last %d days", MAX_LOOKBACK_DAYS)
            return
        latest_day, latest = found[0]
        previous = found[1][1] if len(found) > 1 else latest
        self._eod = _EodData(latest_day, latest, previous)
        log.info("Massive end-of-day prices loaded for %s", latest_day.isoformat())
        for ticker in self._tickers:
            self._write_eod(ticker)

    async def _grouped_daily(self, day: date) -> dict[str, float]:
        resp = await self._client.get(
            GROUPED_PATH.format(day=day.isoformat()), params={"adjusted": "true"}
        )
        resp.raise_for_status()
        return parse_grouped_daily(resp.json())

    def _write_eod(self, ticker: str) -> None:
        eod = self._eod
        if eod is None or ticker not in eod.closes:
            return  # unknown ticker: stays null
        close = eod.closes[ticker]
        self.cache.update(ticker, close, eod.prev_closes.get(ticker, close), eod.timestamp)
```

Design notes:

- **Parsing is pure functions** (`pick_price`, `parse_snapshot`, `parse_grouped_daily`), tested with plain dicts.
- **Unknown tickers** are simply absent from responses: no cache entry, `null` in the API, trades rejected (PLAN §6).
- **The key goes in the `Authorization` header**, never in URLs, so it cannot leak through logged URLs or exception messages.
- **`today` and `transport` are injectable** so tests need neither the network nor the real date.
- **Timestamps** are the last trade time, so on Starter and Developer plans they are up to 15 minutes old. In eod mode they are the approximate close of the trading day.
- **Paid tiers** can poll faster by passing `poll_interval=2..5`. PLAN §5 keeps environment variables to three, so this is a code change, not a variable.

---

## 12. SSE stream

```python
# backend/app/market/stream.py
"""GET /api/stream/prices: one SSE event per tick with every priced ticker."""
import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .cache import PriceCache

router = APIRouter()

TICK_SECONDS = 0.5
RETRY_MS = 2000


def format_prices_event(cache: PriceCache) -> str:
    """One SSE `data:` event holding the full current state, sorted by ticker."""
    prices = [entry.to_dict() for _, entry in sorted(cache.get_all().items())]
    return f"data: {json.dumps({'prices': prices}, separators=(',', ':'))}\n\n"


async def price_events(
    cache: PriceCache,
    is_disconnected: Callable[[], Awaitable[bool]],
    interval: float = TICK_SECONDS,
) -> AsyncIterator[str]:
    """Yield the full state immediately, then again every `interval` seconds until disconnect."""
    yield f"retry: {RETRY_MS}\n\n"  # browser reconnect delay
    while not await is_disconnected():
        yield format_prices_event(cache)
        await asyncio.sleep(interval)


@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    return StreamingResponse(
        price_events(cache, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```

Wire format of one event (PLAN §6):

```
data: {"prices":[{"ticker":"AAPL","price":190.02,"previous_price":190.0,"reference_price":190.0,"direction":"up","timestamp":"2026-12-14T15:30:00.500Z"},{"ticker":"MSFT","price":419.97,"previous_price":420.0,"reference_price":420.0,"direction":"down","timestamp":"2026-12-14T15:30:00.500Z"}]}

```

- **Full state on connect.** The first `data:` event is sent before the first sleep and has the same format as every later one, so reconnecting clients need no special handling.
- **Every tick sends every ticker**, even with Massive where prices change every 15 s or less. The frontend flashes only when a displayed price differs from the last one received, so repeats are harmless, and they double as a keep-alive.
- **A ticker with no price yet is absent** from the event. The frontend shows `—` for watchlist entries it has no price for.
- **Disconnects** end the generator at the next tick, so no task leaks. Starlette also cancels the generator when the client goes away.
- **The generator is a plain function of the cache**, so tests drive it directly without an HTTP client (§15.5).

Browser side, for reference (frontend agent owns this):

```ts
const es = new EventSource("/api/stream/prices");
es.onmessage = (e) => {
  const { prices } = JSON.parse(e.data) as { prices: PriceUpdate[] };
  prices.forEach(applyPrice);            // ring buffer, flash if displayed price changed
};
es.onerror = () => setStatus(es.readyState === EventSource.CLOSED ? "disconnected" : "reconnecting");
es.onopen = () => setStatus("connected");
```

---

## 13. App wiring and usage

### 13.1 Startup and shutdown

```python
# backend/app/main.py (market data parts only)
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request

from app.database import get_position_tickers, get_watchlist_tickers, init_db
from app.market import MarketDataSource, PriceCache, create_market_data_source
from app.market.stream import router as stream_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(set(get_watchlist_tickers()) | set(get_position_tickers()))
    app.state.price_cache = cache
    app.state.market_source = source
    try:
        yield
    finally:
        await source.stop()


app = FastAPI(lifespan=lifespan)
app.include_router(stream_router)


# Dependencies for route handlers
def get_price_cache(request: Request) -> PriceCache:
    return request.app.state.price_cache


def get_market_source(request: Request) -> MarketDataSource:
    return request.app.state.market_source
```

Run with one worker (PLAN §6, §11):

```bash
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```

### 13.2 Keeping the priced set equal to watchlist ∪ positions

The app owns this rule in one helper:

```python
# backend/app/services/pricing.py
from app.database import get_position_tickers, get_watchlist_tickers
from app.market import MarketDataSource


async def sync_priced_tickers(source: MarketDataSource) -> None:
    """Price exactly the union of the watchlist and open positions (PLAN.md §6)."""
    wanted = set(get_watchlist_tickers()) | set(get_position_tickers())
    await source.set_tickers(wanted)
```

| Event | Call | Why |
|---|---|---|
| Startup | `source.start(watchlist ∪ positions)` | |
| Watchlist add (API or chat) | `source.add_ticker(t)` | Simulator prices it at once |
| Watchlist remove (API or chat) | `sync_priced_tickers(source)` | Keeps the ticker if it is still held |
| Sell that closes a position | `sync_priced_tickers(source)` | Drops it if it is not watched |
| Reset | `sync_priced_tickers(source)` after the DB transaction commits | Back to the default watchlist |
| Buy | nothing | A buy needs a cached price, so the ticker is already priced |

Call these **after** the database change commits, so a failed transaction never changes the priced set.

### 13.3 Reading the cache from other services

Trade execution (PLAN §8 trade rules):

```python
class TradeRejected(Exception):
    """Mapped to HTTP 400."""

entry = cache.get(ticker)
if entry is None:
    raise TradeRejected(f"No price available for {ticker}")
fill_price = round(entry.price, 2)  # the price the user saw
```

`GET /api/watchlist` items:

```python
def watchlist_item(ticker: str, cache: PriceCache) -> dict:
    entry = cache.get(ticker)
    return {
        "ticker": ticker,
        "price": round(entry.price, 2) if entry else None,
        "previous_price": round(entry.previous_price, 2) if entry else None,
        "reference_price": round(entry.reference_price, 2) if entry else None,
    }
```

`GET /api/portfolio` position valuation:

```python
price = cache.get_price(pos.ticker)  # None if no price yet
market_value = round(pos.quantity * price, 2) if price is not None else None
unrealized_pnl = round((price - pos.avg_cost) * pos.quantity, 2) if price is not None else None
```

Chat context line:

```python
entry = cache.get(t)
line = f"{t}: ${entry.price:.2f} ({entry.change_percent:+.2f}% today)" if entry else f"{t}: no price yet"
```

The portfolio snapshot task (every 60 s, PLAN §7) values positions the same way. A position with no cached price is valued at its `avg_cost`, so total value does not drop to cash only while Massive is still on its first poll. (This fallback is the portfolio agent's call; it is noted here because it touches the cache.)

---

## 14. Worked examples

### 14.1 Watch the source from the command line

```python
# backend/app/market/__main__.py
"""Watch the active market data source: `uv run python -m app.market [seconds]`."""
import asyncio
import logging
import sys

from . import PriceCache, create_market_data_source

TICKERS = ["AAPL", "MSFT", "NVDA", "JPM", "PYPL"]


async def main(seconds: float) -> None:
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(TICKERS)
    try:
        for _ in range(int(seconds / 0.5)):
            await asyncio.sleep(0.5)
            row = "  ".join(
                f"{u.ticker:<5}{u.price:>9.2f} {u.change_percent:+.2f}% {u.direction:<4}"
                for _, u in sorted(cache.get_all().items())
            )
            print(row or "waiting for first prices...")
    finally:
        await source.stop()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main(float(sys.argv[1]) if len(sys.argv) > 1 else 5.0))
```

```bash
cd backend
uv run python -m app.market 3
```

Output with the simulator (values vary per run):

```
INFO:app.market.factory:Market data source: built-in simulator
AAPL    190.00 +0.00% flat  JPM     220.00 +0.00% flat  MSFT    420.00 +0.00% flat  NVDA    140.00 +0.00% flat  PYPL    125.64 +0.00% flat
AAPL    190.00 -0.00% down  JPM     220.01 +0.01% up    MSFT    420.00 +0.00% up    NVDA    140.00 -0.00% down  PYPL    125.64 +0.00% up
AAPL    190.02 +0.01% up    JPM     220.03 +0.01% up    MSFT    420.03 +0.01% up    NVDA    140.05 +0.04% up    PYPL    125.63 -0.01% down
```

The first row is written by `start()` before any tick, so every direction is `flat`. `PYPL` is not in the seed table; its seed price ($125.64) comes from `params_for("PYPL")` and is the same on every run. Rows such as `MSFT 420.00 +0.00% up` show `direction` coming from the unrounded prices (§4).

### 14.2 Using a source directly

```python
cache = PriceCache()
source = SimulatorDataSource(cache, seed=1)
await source.start(["AAPL"])

cache.get("AAPL")
# PriceUpdate(ticker='AAPL', price=190.0, previous_price=190.0, reference_price=190.0, ...)  direction 'flat'

await source.add_ticker("ZZZZ")       # unknown symbol: deterministic seed price
cache.get_price("ZZZZ")               # 99.66, the same after every restart

await asyncio.sleep(1.1)              # two ticks
cache.get("AAPL").direction           # 'up' or 'down'

await source.set_tickers({"ZZZZ"})    # removes AAPL from simulation and cache
cache.get("AAPL")                     # None -> trades on AAPL now return 400

await source.stop()
```

### 14.3 Massive, snapshot mode

Request sent every 15 s:

```
GET https://api.massive.com/v2/snapshot/locale/us/markets/stocks/tickers?tickers=AAPL,MSFT
Authorization: Bearer <key>
```

Response item and what lands in the cache:

```json
{"ticker": "AAPL", "lastTrade": {"p": 192.50, "t": 1765900799123456789}, "prevDay": {"c": 191.25}, "day": {"c": 192.40}}
```

```python
PriceUpdate(ticker="AAPL", price=192.5, previous_price=192.31,  # the previous poll's price
            reference_price=191.25,
            timestamp=datetime(2025, 12, 16, 15, 59, 59, 123457, tzinfo=timezone.utc))
```

Right after Massive's daily reset `lastTrade` and `day` can be empty; `pick_price` then falls back to `min.c`, then `prevDay.c`.

### 14.4 Massive, free plan

```
GET /v2/snapshot/...                         → 403    switch to eod mode
GET /v2/aggs/grouped/.../stocks/2026-12-14   → 0 results (Monday, not published yet)
                                               Sunday and Saturday skipped, no call
GET /v2/aggs/grouped/.../stocks/2026-12-11   → AAPL c=192.40 ...  (Friday)   12 s later
GET /v2/aggs/grouped/.../stocks/2026-12-10   → AAPL c=190.00 ...  (Thursday) 12 s later
cache: AAPL price 192.40, reference 190.00, timestamp 2026-12-11T21:00:00.000Z
next refresh in 1 h: one call for 2026-12-14; if still empty, Friday is already loaded, so stop.
once Monday's close is published: that one call returns it, Friday's closes become the reference
```

---

## 15. Tests

All tests run offline: the simulator uses fixed seeds, and Massive uses `httpx.MockTransport`. Async tests rely on `asyncio_mode = "auto"` (§3). The Massive unit tests never call `start()`: they drive one poll at a time with `_poll_once()`, because a running background loop would poll at the same time and make call counts unpredictable. The contract tests (§15.4) cover the running loop.

```bash
cd backend
uv run pytest tests/market -q
```

### 15.1 Models, cache and tickers

```python
# backend/tests/market/test_models_cache_tickers.py
from datetime import datetime, timezone

import pytest

from app.market import InvalidTickerError, PriceCache, normalize_ticker

TS = datetime(2026, 12, 11, 15, 30, 0, 500000, tzinfo=timezone.utc)


def test_first_update_is_flat_and_previous_tracks_old_price():
    cache = PriceCache()
    first = cache.update("AAPL", 190.0, 190.0, TS)
    assert first.previous_price == 190.0
    assert first.direction == "flat"

    up = cache.update("AAPL", 190.5, 190.0, TS)
    assert up.previous_price == 190.0
    assert up.direction == "up"
    assert cache.update("AAPL", 190.1, 190.0, TS).direction == "down"


def test_change_percent_and_wire_format():
    cache = PriceCache()
    cache.update("AAPL", 192.31, 190.0, TS)
    entry = cache.update("AAPL", 192.4999, 190.0, TS)
    assert entry.change_percent == pytest.approx((192.4999 - 190) / 190 * 100)
    assert entry.to_dict() == {
        "ticker": "AAPL",
        "price": 192.5,
        "previous_price": 192.31,
        "reference_price": 190.0,
        "direction": "up",
        "timestamp": "2026-12-11T15:30:00.500Z",
    }


def test_zero_reference_price_does_not_divide_by_zero():
    assert PriceCache().update("X", 1.0, 0.0).change_percent == 0.0


def test_remove_clear_version_and_snapshot_copy():
    cache = PriceCache()
    v0 = cache.version
    cache.update("AAPL", 1.0, 1.0)
    cache.update("MSFT", 2.0, 2.0)
    assert cache.version == v0 + 2

    snapshot = cache.get_all()
    cache.remove("AAPL")
    assert "AAPL" in snapshot and "AAPL" not in cache
    assert cache.get("AAPL") is None and cache.get_price("AAPL") is None

    v1 = cache.version
    cache.remove("AAPL")  # already gone: no change
    assert cache.version == v1
    cache.clear()
    assert len(cache) == 0


@pytest.mark.parametrize(("raw", "expected"), [("aapl ", "AAPL"), ("brk.b", "BRK.B"), ("V", "V")])
def test_normalize_valid(raw, expected):
    assert normalize_ticker(raw) == expected


@pytest.mark.parametrize("raw", ["", "  ", "TOOLONG", "AB1", "A.BCD", "$AAPL", "BRK.", None])
def test_normalize_invalid(raw):
    with pytest.raises(InvalidTickerError):
        normalize_ticker(raw)
```

### 15.2 Simulator

```python
# backend/tests/market/test_simulator.py
import asyncio
import math
import statistics
from itertools import pairwise

import pytest

from app.market import PriceCache
from app.market.seeds import SEED_PRICES, TickerParams, params_for
from app.market.simulator import GBMSimulator, SimulatorDataSource

# --- seeds ----------------------------------------------------------------


def test_known_seed():
    assert params_for("AAPL").seed_price == 190.0
    assert params_for("AAPL").sector == "tech"


def test_unknown_ticker_params_are_deterministic_and_in_range():
    p = params_for("PYPL")
    assert p == params_for("PYPL")
    assert 10.0 <= p.seed_price <= 500.0
    assert 0.20 <= p.sigma <= 0.60
    assert p.sector == "other"
    assert params_for("ZZZZ").seed_price != p.seed_price


def test_default_watchlist_is_seeded():
    defaults = {"AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"}
    assert defaults <= SEED_PRICES.keys()


# --- GBM maths --------------------------------------------------------------


def _log_returns(prices: list[float]) -> list[float]:
    return [math.log(b / a) for a, b in pairwise(prices)]


def test_prices_stay_positive_even_with_huge_volatility():
    sim = GBMSimulator(seed=1, time_scale=1e4, event_probability=0.01)
    sim.add("WILD", TickerParams(seed_price=1.0, sigma=2.0))
    for _ in range(20_000):
        assert sim.step()["WILD"] > 0


def test_log_return_statistics_match_gbm():
    sim = GBMSimulator(seed=7, event_probability=0.0)
    sim.add("T", TickerParams(seed_price=100.0, sigma=0.3, mu=0.0))
    prices = [sim.price("T")] + [sim.step()["T"] for _ in range(50_000)]
    returns = _log_returns(prices)
    dt = 0.5 / (252 * 6.5 * 3600)
    expected_sd = 0.3 * math.sqrt(dt)
    assert statistics.stdev(returns) == pytest.approx(expected_sd, rel=0.03)
    standard_error = expected_sd / math.sqrt(len(returns))
    assert abs(statistics.fmean(returns) - (-0.5 * 0.3**2 * dt)) < 4 * standard_error


def test_same_seed_same_prices_different_seed_different_prices():
    def run(seed):
        sim = GBMSimulator(seed=seed)
        sim.add("AAPL")
        sim.add("PYPL")
        return [sim.step() for _ in range(100)]

    assert run(1) == run(1)
    assert run(1) != run(2)


def test_sector_correlation():
    sim = GBMSimulator(seed=3, event_probability=0.0)
    for t in ("AAPL", "MSFT", "JPM", "PYPL"):
        sim.add(t)
    history = {t: [sim.price(t)] for t in sim.tickers}
    for _ in range(20_000):
        for t, p in sim.step().items():
            history[t].append(p)
    r = {t: _log_returns(p) for t, p in history.items()}
    assert statistics.correlation(r["AAPL"], r["MSFT"]) == pytest.approx(0.61, abs=0.05)
    assert statistics.correlation(r["AAPL"], r["JPM"]) == pytest.approx(0.25, abs=0.05)
    assert statistics.correlation(r["AAPL"], r["PYPL"]) == pytest.approx(0.25, abs=0.05)


def test_events_move_price_two_to_five_percent():
    sim = GBMSimulator(seed=5, event_probability=1.0)
    sim.add("T", TickerParams(seed_price=100.0, sigma=1e-9, mu=0.0))
    prev = 100.0
    for _ in range(200):
        price = sim.step()["T"]
        assert 0.0199 <= abs(price / prev - 1) <= 0.0501
        prev = price


def test_no_large_moves_without_events():
    sim = GBMSimulator(seed=5, event_probability=0.0)
    sim.add("NVDA")
    prev = sim.price("NVDA")
    for _ in range(10_000):
        price = sim.step()["NVDA"]
        assert abs(price / prev - 1) < 0.01
        prev = price


# --- ticker set -----------------------------------------------------------


def test_add_remove_and_readd_resumes():
    sim = GBMSimulator(seed=1)
    assert sim.add("AAPL") == 190.0
    assert sim.reference_price("AAPL") == 190.0
    for _ in range(10):
        sim.step()
    last = sim.price("AAPL")
    sim.remove("AAPL")
    assert "AAPL" not in sim.step()
    assert sim.add("AAPL") == last
    assert sim.reference_price("AAPL") == 190.0


# --- adapter ----------------------------------------------------------------


async def test_start_prices_before_first_tick_and_add_is_immediate():
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=10, seed=1)
    await source.start(["AAPL"])
    assert cache.get_price("AAPL") == 190.0
    await source.add_ticker("ZZZZ")
    assert cache.get_price("ZZZZ") == params_for("ZZZZ").seed_price
    await source.stop()


async def test_ticks_update_cache_and_removed_ticker_stays_gone():
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=0.01, seed=1)
    await source.start(["AAPL", "MSFT"])
    await asyncio.sleep(0.1)
    assert cache.get("AAPL").price != 190.0
    assert cache.get("AAPL").reference_price == 190.0

    await source.remove_ticker("MSFT")
    await asyncio.sleep(0.05)
    assert cache.get("MSFT") is None
    assert source.get_tickers() == {"AAPL"}
    await source.stop()
    await source.stop()  # idempotent


async def test_tick_errors_do_not_kill_the_loop(monkeypatch):
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=0.01, seed=1)
    await source.start(["AAPL"])
    calls = {"n": 0}
    real_step = source._sim.step

    def flaky_step():
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real_step()

    monkeypatch.setattr(source._sim, "step", flaky_step)
    await asyncio.sleep(0.1)
    assert calls["n"] > 2
    assert not source._task.done()
    await source.stop()
```

### 15.3 Massive

```python
# backend/tests/market/test_massive.py
from datetime import date

import httpx
import pytest

from app.market import PriceCache
from app.market.massive_source import (
    MassiveDataSource,
    parse_grouped_daily,
    parse_snapshot,
    pick_price,
)

# --- parsing ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("item", "expected"),
    [
        ({"lastTrade": {"p": 192.5}, "min": {"c": 1}, "day": {"c": 2}, "prevDay": {"c": 3}}, 192.5),
        ({"lastTrade": {"p": 0}, "min": {"c": 192.4}, "prevDay": {"c": 3}}, 192.4),
        ({"lastTrade": None, "min": {}, "day": {"c": 192.3}, "prevDay": {"c": 3}}, 192.3),
        ({"day": {"c": 0}, "prevDay": {"c": 191.25}}, 191.25),
        ({}, None),
    ],
)
def test_pick_price_fallback_order(item, expected):
    assert pick_price(item) == expected


def test_parse_snapshot_reference_and_timestamp():
    payload = {
        "status": "OK",
        "tickers": [
            {"ticker": "AAPL", "lastTrade": {"p": 192.5, "t": 1765900799123456789}, "prevDay": {"c": 191.25}},
            {"ticker": "DEAD", "day": {"c": 0}},  # no usable price: skipped
        ],
    }
    [(ticker, price, reference, ts)] = parse_snapshot(payload)
    assert (ticker, price, reference) == ("AAPL", 192.5, 191.25)
    assert ts.year == 2025 and ts.tzinfo is not None


def test_parse_grouped_daily_handles_empty_days():
    assert parse_grouped_daily({"status": "OK", "resultsCount": 0}) == {}
    assert parse_grouped_daily({"results": [{"T": "AAPL", "c": 192.4}]}) == {"AAPL": 192.4}


# --- helpers ----------------------------------------------------------------


def snapshot_handler(prices: dict[str, float], calls: list | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(request)
        assert request.headers["Authorization"] == "Bearer test-key"
        assert "apiKey" not in str(request.url)
        wanted = request.url.params["tickers"].split(",")
        items = [
            {"ticker": t, "lastTrade": {"p": prices[t], "t": 0}, "prevDay": {"c": prices[t] - 1}}
            for t in wanted
            if t in prices
        ]
        return httpx.Response(200, json={"status": "OK", "tickers": items})

    return handler


async def make_source(handler, tickers=(), **kwargs) -> MassiveDataSource:
    """A source whose polls the test drives by calling _poll_once(); the loop is never started."""
    source = MassiveDataSource(
        PriceCache(),
        api_key="test-key",
        transport=httpx.MockTransport(handler),
        eod_call_gap=0,
        **kwargs,
    )
    for ticker in tickers:
        await source.add_ticker(ticker)
    return source


# --- snapshot mode ------------------------------------------------------------


async def test_snapshot_poll_writes_cache_and_skips_unknown():
    source = await make_source(snapshot_handler({"AAPL": 192.5}), tickers=["AAPL", "NOPE"])
    assert await source._poll_once() == 15.0
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (192.5, 191.5)
    assert source.cache.get("NOPE") is None
    await source.stop()


async def test_added_ticker_waits_for_next_poll():
    source = await make_source(snapshot_handler({"AAPL": 1.0, "PYPL": 2.0}), tickers=["AAPL"])
    await source._poll_once()
    await source.add_ticker("PYPL")
    assert source.cache.get("PYPL") is None
    await source._poll_once()
    assert source.cache.get_price("PYPL") == 2.0
    await source.stop()


async def test_no_tickers_means_no_request():
    calls: list = []
    source = await make_source(snapshot_handler({}, calls))
    await source._poll_once()
    assert calls == []
    await source.stop()


async def test_errors_keep_last_prices():
    state = {"fail": None}

    def handler(request):
        if state["fail"] == "500":
            return httpx.Response(500)
        if state["fail"] == "timeout":
            raise httpx.ConnectTimeout("timed out")
        if state["fail"] == "garbage":
            return httpx.Response(200, content=b"not json")
        return snapshot_handler({"AAPL": 192.5})(request)

    source = await make_source(handler, tickers=["AAPL"])
    await source._poll_once()
    for failure in ("500", "timeout", "garbage"):
        state["fail"] = failure
        assert await source._poll_once() == 15.0
        assert source.cache.get_price("AAPL") == 192.5
    await source.stop()


async def test_rate_limit_backoff_doubles_caps_and_resets():
    state = {"status": 429}

    def handler(request):
        if state["status"] == 429:
            return httpx.Response(429)
        return snapshot_handler({"AAPL": 1.0})(request)

    source = await make_source(handler, tickers=["AAPL"], poll_interval=15, max_backoff=100)
    assert [await source._poll_once() for _ in range(3)] == [30, 60, 100]
    state["status"] = 200
    assert await source._poll_once() == 15
    state["status"] = 429
    assert await source._poll_once() == 30
    await source.stop()


async def test_bad_key_retries_slowly():
    source = await make_source(lambda r: httpx.Response(401), tickers=["AAPL"], max_backoff=300)
    assert await source._poll_once() == 300
    assert source.mode == "snapshot"
    await source.stop()


# --- end-of-day mode ----------------------------------------------------------


GROUPED = {
    "2026-12-10": {"AAPL": 190.0, "MSFT": 420.0},  # Thursday
    "2026-12-11": {"AAPL": 192.4, "MSFT": 424.1},  # Friday
}


def eod_handler(calls: list):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.startswith("/v2/snapshot"):
            return httpx.Response(403, json={"status": "NOT_AUTHORIZED"})
        day = request.url.path.rsplit("/", 1)[1]
        calls.append(day)
        results = [{"T": t, "c": c} for t, c in GROUPED.get(day, {}).items()]
        body = {"status": "OK", "resultsCount": len(results)}
        if results:
            body["results"] = results
        return httpx.Response(200, json=body)

    return handler


async def test_403_switches_to_eod_and_walks_back_over_weekend():
    calls: list[str] = []
    today = {"d": date(2026, 12, 13)}  # Sunday
    source = await make_source(eod_handler(calls), tickers=["AAPL", "NOPE"], today=lambda: today["d"])

    assert await source._poll_once() == 0.0  # 403 on snapshot
    assert source.mode == "eod"
    assert await source._poll_once() == 3600.0
    assert calls == ["2026-12-11", "2026-12-10"]  # weekend skipped without calls

    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price) == (192.4, 190.0)
    assert entry.to_dict()["timestamp"] == "2026-12-11T21:00:00.000Z"
    assert source.cache.get("NOPE") is None

    # Added ticker is priced at once from loaded data
    await source.add_ticker("MSFT")
    assert source.cache.get_price("MSFT") == 424.1

    # Hourly refresh on the weekend: Friday is already loaded, no calls
    calls.clear()
    await source._poll_once()
    assert calls == []
    assert source.cache.get_price("AAPL") == 192.4

    # Monday's close is published: one call, Friday becomes the reference
    GROUPED["2026-12-14"] = {"AAPL": 195.0}
    today["d"] = date(2026, 12, 14)
    calls.clear()
    try:
        await source._poll_once()
    finally:
        del GROUPED["2026-12-14"]
    assert calls == ["2026-12-14"]
    entry = source.cache.get("AAPL")
    assert (entry.price, entry.reference_price, entry.previous_price) == (195.0, 192.4, 192.4)
    assert entry.direction == "up"
    await source.stop()


async def test_eod_with_no_data_at_all_writes_nothing():
    def handler(request):
        if request.url.path.startswith("/v2/snapshot"):
            return httpx.Response(403)
        return httpx.Response(200, json={"status": "OK", "resultsCount": 0})

    source = await make_source(handler, tickers=["AAPL"], today=lambda: date(2026, 12, 14))
    await source._poll_once()
    assert await source._poll_once() == 3600.0
    assert source.cache.get("AAPL") is None
    await source.stop()
```

### 15.4 Contract tests (both sources)

```python
# backend/tests/market/test_contract.py
import asyncio

import httpx
import pytest

from app.market import MarketDataSource, PriceCache
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource


def massive_handler(request: httpx.Request) -> httpx.Response:
    tickers = request.url.params["tickers"].split(",")
    items = [{"ticker": t, "lastTrade": {"p": 100.0}, "prevDay": {"c": 99.0}} for t in tickers]
    return httpx.Response(200, json={"status": "OK", "tickers": items})


@pytest.fixture(params=["simulator", "massive"])
async def source(request):
    cache = PriceCache()
    if request.param == "simulator":
        src: MarketDataSource = SimulatorDataSource(cache, update_interval=0.01, seed=42)
    else:
        src = MassiveDataSource(
            cache, api_key="k", poll_interval=0.01, transport=httpx.MockTransport(massive_handler)
        )
    yield src
    await src.stop()


async def test_prices_appear_change_set_and_disappear(source):
    await source.start({"AAPL", "MSFT"})
    await asyncio.sleep(0.05)
    assert source.cache.get_price("AAPL") is not None

    await source.add_ticker("PYPL")
    await source.add_ticker("PYPL")  # no-op
    await asyncio.sleep(0.05)
    assert source.cache.get_price("PYPL") is not None

    await source.remove_ticker("AAPL")
    await source.remove_ticker("AAPL")  # no-op
    assert source.cache.get("AAPL") is None
    await asyncio.sleep(0.05)
    assert source.cache.get("AAPL") is None  # later ticks/polls do not bring it back

    await source.set_tickers({"MSFT", "JPM"})
    await asyncio.sleep(0.05)
    assert source.get_tickers() == {"MSFT", "JPM"}
    assert set(source.cache.get_all()) == {"MSFT", "JPM"}


async def test_get_tickers_returns_a_copy(source):
    await source.start({"AAPL"})
    source.get_tickers().add("HACK")
    assert source.get_tickers() == {"AAPL"}


async def test_stop_is_idempotent_and_leaves_no_task(source):
    await source.start({"AAPL"})
    await source.stop()
    await source.stop()
    assert source._task is None
```

### 15.5 Factory and SSE stream

```python
# backend/tests/market/test_stream.py
import json
from datetime import datetime, timezone

import pytest

from app.market import PriceCache, create_market_data_source
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource
from app.market.stream import format_prices_event, price_events


@pytest.mark.parametrize(("key", "expected"), [(None, SimulatorDataSource), ("", SimulatorDataSource),
                                               ("   ", SimulatorDataSource), ("abc", MassiveDataSource)])
async def test_factory_chooses_by_env(monkeypatch, key, expected):
    if key is None:
        monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    else:
        monkeypatch.setenv("MASSIVE_API_KEY", key)
    source = create_market_data_source(PriceCache())
    assert type(source) is expected
    await source.stop()


def test_event_format_is_sorted_full_state():
    cache = PriceCache()
    ts = datetime(2026, 12, 11, 15, 30, tzinfo=timezone.utc)
    cache.update("MSFT", 420.0, 420.0, ts)
    cache.update("AAPL", 190.0, 190.0, ts)
    cache.update("AAPL", 190.5, 190.0, ts)
    event = format_prices_event(cache)
    assert event.startswith("data: ") and event.endswith("\n\n")
    prices = json.loads(event[len("data: "):])["prices"]
    assert [p["ticker"] for p in prices] == ["AAPL", "MSFT"]
    assert prices[0] == {
        "ticker": "AAPL", "price": 190.5, "previous_price": 190.0, "reference_price": 190.0,
        "direction": "up", "timestamp": "2026-12-11T15:30:00.000Z",
    }


def test_empty_cache_sends_empty_list():
    assert format_prices_event(PriceCache()) == 'data: {"prices":[]}\n\n'


async def test_stream_sends_state_immediately_then_stops_on_disconnect():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    checks = iter([False, False, True])

    async def is_disconnected():
        return next(checks)

    events = [e async for e in price_events(cache, is_disconnected, interval=0)]
    assert events[0] == "retry: 2000\n\n"
    assert len(events) == 3  # retry + two data events, then disconnect
    assert all('"AAPL"' in e for e in events[1:])
```

### 15.6 E2E (owned by the test agent, listed for completeness)

PLAN §12 asks for "prices are streaming" and "SSE resilience". With the simulator these work like this:

- Within 2 s of page load every default ticker shows a price, and within 5 s at least one price has changed.
- Adding `ZZZZ` shows a price at once (simulator), and removing it removes the row.
- Blocking `/api/stream/prices` with `page.route` turns the status dot yellow or red; unblocking it turns it green again and prices resume.

---

## 16. Tuning knobs

None of these are environment variables; PLAN §5 keeps configuration to three variables. Change them in code.

| Knob | Where | Default | Effect |
|---|---|---|---|
| `update_interval` | `SimulatorDataSource` | `0.5` s | Wall-clock time between ticks |
| `time_scale` | `SimulatorDataSource` | `1.0` | Market time per tick; `10` makes an hour look like ten |
| `event_probability` | `SimulatorDataSource` / `GBMSimulator` | `0.0005` | How often 2-5% jumps happen |
| `sigma`, `mu`, `sector` | `SEED_PRICES` | per ticker | Volatility, drift, correlation group |
| `SECTORS` betas | `seeds.py` | 0.5 / 0.6 | Strength of market and sector co-movement |
| `poll_interval` | `MassiveDataSource` | `15` s | Snapshot polling; 2-5 s on real-time plans |
| `eod_refresh` | `MassiveDataSource` | `3600` s | End-of-day refresh on the free plan |
| `eod_call_gap` | `MassiveDataSource` | `12` s | Spacing of Grouped Daily calls (5 calls/min) |
| `error_retry` | `MassiveDataSource` | `60` s | Retry after an error in end-of-day mode |
| `max_backoff` | `MassiveDataSource` | `300` s | Cap for `429` backoff; retry delay after `401` |
| `TICK_SECONDS` | `stream.py` | `0.5` s | SSE event interval |

---

## 17. Changes from the earlier documents

For agents who read [MARKET_INTERFACE.md](MARKET_INTERFACE.md), [MARKET_SIMULATOR.md](MARKET_SIMULATOR.md) or [MASSIVE_API.md](MASSIVE_API.md) first. Where they differ, follow this document.

| Area | Earlier | Now | Why |
|---|---|---|---|
| Massive loop | Errors handled inline in `_run`; any eod-mode error retried after 15 s | `_poll_once()` returns the next delay; eod-mode errors wait `error_retry` (60 s); `401` and eod `403` wait `max_backoff` | Avoids 4 calls/min against a rejected key or plan; testable without sleeping |
| End-of-day refresh | Walked back to two trading days on every hourly refresh, calling for weekend days too | Skips Saturdays and Sundays without a call and stops at the trading day already loaded (usually 1 call) | Saves calls on the 5 calls/min free plan; prices appear faster on Mondays |
| `add_ticker` in eod mode | Only when `mode == "eod"` | Whenever end-of-day data is loaded; no-op for a known ticker | Same behaviour, simpler condition |
| Massive parsing | Inside the class | Pure functions `pick_price`, `parse_snapshot`, `parse_grouped_daily` | Tested with plain dicts |
| `MassiveDataSource` | Real date only | `today` is injectable | Weekend walk-back tested deterministically |
| SSE | Generator inside the route | `price_events(cache, is_disconnected)` and `format_prices_event(cache)` | Testable without an HTTP client |
| `MarketDataSource` | No name | `name` class attribute (`"simulator"`, `"massive"`) | Logging and diagnostics |
| `set_tickers` | Set order | Sorted order | Deterministic logs and tests |
| `sync_priced_tickers` | Took `db` as an argument | Calls the database module's functions | Matches `main.py` wiring |
| `PriceCache` | `version` read without the lock | Read under the lock; `__len__`, `__contains__` | Consistency |
| `SimulatorDataSource` | Fixed event probability | `event_probability` exposed | Tests can turn events off |
| `GBMSimulator.add` | Always `params_for` | Optional explicit `TickerParams` | Tests can use extreme parameters |
| Tests | Lists of cases | Complete test files (§15) | Copy and run |

---

## 18. Changes after the code review

Made on 2026-12-14 to resolve the findings in [MARKET_DATA_REVIEW.md](MARKET_DATA_REVIEW.md). The code in `backend/` is authoritative; the code blocks above show the original design.

| Area | Design above | Now | Review finding |
|---|---|---|---|
| Lockfile and packaging | No `uv.lock`; `pythonpath = ["."]` and a dead hatch section | `uv.lock` committed; hatchling `[build-system]`, so `app` is installed editable; `pytest-cov` and `ruff` dev dependencies with ruff config | 3.1, 3.9 |
| App wiring | Described in §13 only | `app/main.py` (lifespan, `/api/health`, stream router), `app/services/pricing.py` (`priced_tickers`, `sync_priced_tickers`), `app/database/` (schema of PLAN §7, seed, `init_db`, `get_watchlist_tickers`, `get_position_tickers`) | 3.2 |
| Database location | | `/app/db/finally.db` when `/app/db` exists (Docker), else `<repo>/db/finally.db`. `db/.gitkeep` is committed and the database files are gitignored | 3.2 |
| `MassiveDataSource` client | Created in `__init__`, closed by `stop()` | Created lazily by `_http()`, closed and cleared by `stop()`, so the source can be started again | 3.3 |
| `MarketDataSource` | `_task` defined by each subclass | Base class owns `_task` and exposes `is_running`; the contract allows restart after `stop()` | 3.3, 3.9 |
| End-of-day walk | 403 switch returned delay `0`; a 429 discarded the walk | 403 switch returns `eod_call_gap`; days with published closes are kept in `_fetched_days` until the walk completes | 3.4 |
| SSE | Own 0.5 s timer, full state every 0.5 s | Polls `cache.snapshot()` every 50 ms and sends one event per cache change (each simulator tick, each Massive poll, each removal); `: keep-alive` comment after 15 s without change. `format_prices_event` takes the price mapping, not the cache | 3.5 |
| `PriceCache` | | `snapshot()` returns `(version, prices)` read together under the lock | 3.5 |
| Timestamps | Assumed UTC-aware | `format_timestamp` converts aware datetimes to UTC and treats naive ones as UTC | 3.6 |
| `PriceUpdate.direction` | | Docstring tells clients to flash on a change in the displayed price | 3.7 |
| Simulator speed | `time_scale = 1.0` | `SimulatorDataSource` defaults to `DEMO_TIME_SCALE = 10`; `GBMSimulator` keeps real time. AAPL now moves about 4-5 cents a tick and ~0.6 % in 5 minutes | 3.8 |
| Style | `timezone.utc` | `datetime.UTC`; whole backend formatted with `ruff format` | 3.9 |
