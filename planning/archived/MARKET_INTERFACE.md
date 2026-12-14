# Market Data Interface Design

The unified Python API that FinAlly's backend uses for stock prices. One abstract interface has two implementations: the **simulator** (default) and the **Massive client** (used when `MASSIVE_API_KEY` is set). Everything downstream (SSE stream, trades, portfolio valuation, chat context) reads from a shared **price cache** and never knows which source is running.

Related documents:

- [PLAN.md](../PLAN.md) §6: requirements this design implements
- [MASSIVE_API.md](MASSIVE_API.md): the Massive endpoints used here
- [MARKET_SIMULATOR.md](MARKET_SIMULATOR.md): how the simulator generates prices

---

## 1. Overview

```
              ┌──────────────────────────┐
  startup ──▶ │ create_market_data_source│  reads MASSIVE_API_KEY
              └────────────┬─────────────┘
                           │ returns one of
          ┌────────────────┴────────────────┐
          ▼                                 ▼
 SimulatorDataSource                MassiveDataSource
 (GBM, ticks every 0.5 s)           (polls REST every 15 s)
          │ writes                          │ writes
          └───────────────┬─────────────────┘
                          ▼
                     PriceCache   ◀── reads ── SSE /api/stream/prices
                                  ◀── reads ── trades, /api/portfolio, /api/watchlist, chat
```

Rules:

- **Exactly one writer.** Only the active data source writes to the cache.
- **Readers never call the source.** They read the cache. A missing entry means "no price yet" (`null` in the API, trade rejected).
- **The source prices a set of tickers** that the app keeps equal to the union of the watchlist and open positions.
- Everything runs in one process with one uvicorn worker (the cache is in memory).

---

## 2. Module layout

```
backend/app/market/
├── __init__.py          # Public exports (below)
├── models.py            # PriceUpdate
├── tickers.py           # normalize_ticker, InvalidTickerError
├── cache.py             # PriceCache
├── interface.py         # MarketDataSource (abstract base class)
├── factory.py           # create_market_data_source
├── massive_source.py    # MassiveDataSource
├── simulator.py         # SimulatorDataSource + GBMSimulator (see MARKET_SIMULATOR.md)
├── seeds.py             # Seed prices and per-ticker parameters (see MARKET_SIMULATOR.md)
└── stream.py            # FastAPI router for GET /api/stream/prices
```

```python
# backend/app/market/__init__.py
from .cache import PriceCache
from .factory import create_market_data_source
from .interface import MarketDataSource
from .models import PriceUpdate
from .tickers import InvalidTickerError, normalize_ticker

__all__ = [
    "PriceCache", "PriceUpdate", "MarketDataSource",
    "create_market_data_source", "normalize_ticker", "InvalidTickerError",
]
```

The rest of the backend imports only from `app.market`.

---

## 3. Data model: `PriceUpdate`

One immutable record per ticker, holding what PLAN.md §6 asks the cache to keep.

```python
# backend/app/market/models.py
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

Direction = Literal["up", "down", "flat"]


@dataclass(frozen=True, slots=True)
class PriceUpdate:
    ticker: str
    price: float
    previous_price: float      # price before this update (equals price on the first update)
    reference_price: float     # session start (simulator) or previous close (Massive)
    timestamp: datetime        # timezone-aware, UTC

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
        """The SSE / API wire format (PLAN.md §6)."""
        return {
            "ticker": self.ticker,
            "price": round(self.price, 2),
            "previous_price": round(self.previous_price, 2),
            "reference_price": round(self.reference_price, 2),
            "direction": self.direction,
            "timestamp": self.timestamp.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        }
```

- Prices are stored at full precision and rounded to 2 decimals only on output. Trades fill at the stored price rounded to 2 decimals (the trade code calls `round(update.price, 2)`), so the fill matches what the user saw.
- `direction` is computed at read time, comparing `price` with `previous_price`, as PLAN.md specifies.

---

## 4. Ticker normalization

Shared by the watchlist API, the trade API, the chat executor and both sources.

```python
# backend/app/market/tickers.py
import re

_TICKER_RE = re.compile(r"^[A-Z]{1,5}(\.[A-Z]{1,2})?$")


class InvalidTickerError(ValueError):
    pass


def normalize_ticker(raw: str) -> str:
    """Uppercase and validate: 1-5 letters, optional class suffix (BRK.B). Raises InvalidTickerError."""
    ticker = raw.strip().upper()
    if not _TICKER_RE.fullmatch(ticker):
        raise InvalidTickerError(f"Invalid ticker: {raw!r}")
    return ticker
```

The API layer turns `InvalidTickerError` into a `422` (PLAN.md §8).

---

## 5. `PriceCache`

```python
# backend/app/market/cache.py
import threading
from datetime import datetime, timezone

from .models import PriceUpdate


class PriceCache:
    """Latest price per ticker. Written by one data source, read by everyone else."""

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
                price=price,
                previous_price=old.price if old else price,
                reference_price=reference_price,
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
        """A snapshot copy, safe to iterate."""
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
        """Increments on every change. Lets a reader skip work when nothing changed."""
        return self._version
```

- `PriceUpdate` is immutable, so handing entries to readers is safe.
- The lock is cheap insurance: today everything runs on the event loop, but a thread (for example `asyncio.to_thread`) could touch the cache later without a rewrite.
- `previous_price` is "the price before this update". For Massive, a poll that returns the same price produces `direction == "flat"`.

---

## 6. `MarketDataSource` interface

```python
# backend/app/market/interface.py
from abc import ABC, abstractmethod
from collections.abc import Iterable

from .cache import PriceCache


class MarketDataSource(ABC):
    """Produces prices for a set of tickers and writes them to a PriceCache.

    Lifecycle: start() once at app startup, stop() once at shutdown.
    The ticker set can change at any time in between.
    """

    def __init__(self, cache: PriceCache) -> None:
        self.cache = cache

    @abstractmethod
    async def start(self, tickers: Iterable[str]) -> None:
        """Begin producing prices for `tickers` in a background task. Returns promptly."""

    @abstractmethod
    async def stop(self) -> None:
        """Cancel the background task and wait for it. Safe to call twice."""

    @abstractmethod
    async def add_ticker(self, ticker: str) -> None:
        """Start pricing a ticker. No-op if already priced.

        Simulator: the ticker is priced before this returns.
        Massive: the price stays None until the next successful poll.
        """

    @abstractmethod
    async def remove_ticker(self, ticker: str) -> None:
        """Stop pricing a ticker and drop it from the cache. No-op if not priced."""

    @abstractmethod
    def get_tickers(self) -> set[str]:
        """The tickers currently being priced."""

    async def set_tickers(self, tickers: Iterable[str]) -> None:
        """Make the priced set exactly `tickers` (used after reset)."""
        wanted = set(tickers)
        current = self.get_tickers()
        for t in current - wanted:
            await self.remove_ticker(t)
        for t in wanted - current:
            await self.add_ticker(t)
```

Contract shared by both implementations (and tested against both, see §10):

1. Tickers passed in are already normalized (§4).
2. After `start()`, every priced ticker eventually has a cache entry, except tickers Massive does not know.
3. `remove_ticker` removes the cache entry, so a stale price is never traded.
4. Errors inside the background task are logged and never end the task.
5. `stop()` leaves no running tasks.

### Who decides which tickers are priced

The source does not read the database. The app owns the rule "priced = watchlist ∪ open positions" in one helper, called wherever either set changes:

```python
# backend/app/services/pricing.py
async def sync_priced_tickers(db, source: MarketDataSource) -> None:
    wanted = set(db.get_watchlist_tickers()) | set(db.get_position_tickers())
    await source.set_tickers(wanted)
```

| Event | Call |
|---|---|
| Startup | `source.start(watchlist ∪ positions)` |
| Watchlist add (API or chat) | `source.add_ticker(t)` |
| Watchlist remove | `sync_priced_tickers` (keeps the ticker if it is still held) |
| Trade that closes a position | `sync_priced_tickers` (drops it if not watched) |
| Reset | `sync_priced_tickers` |

A buy needs a cached price, so it can only happen on a ticker that is already priced; it never needs to add one.

---

## 7. Factory

```python
# backend/app/market/factory.py
import logging
import os

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)


def create_market_data_source(cache: PriceCache) -> MarketDataSource:
    api_key = os.environ.get("MASSIVE_API_KEY", "").strip()
    if api_key:
        from .massive_source import MassiveDataSource
        log.info("Market data: Massive REST API")
        return MassiveDataSource(cache, api_key=api_key)

    from .simulator import SimulatorDataSource
    log.info("Market data: built-in simulator")
    return SimulatorDataSource(cache)
```

An empty or whitespace-only `MASSIVE_API_KEY` counts as unset (PLAN.md §5). The key is never logged.

---

## 8. `MassiveDataSource`

Polls the REST API (see [MASSIVE_API.md](MASSIVE_API.md)) and writes to the cache. It has two modes, chosen automatically:

| Mode | Used when | Endpoint | Interval | `price` | `reference_price` |
|---|---|---|---|---|---|
| `snapshot` | Plan includes snapshots (Starter+) | Full Market Snapshot, `tickers=` | `poll_interval` (15 s default) | `lastTrade.p` → `min.c` → `day.c` → `prevDay.c` | `prevDay.c` |
| `eod` | Snapshot returns `403` (Basic, free) | Grouped Daily for the last two trading days | `eod_refresh` (1 h default) | Latest trading day's close | Close of the trading day before |

In `eod` mode prices do not move during the day, as PLAN.md warns for the free plan. Refreshing hourly keeps us far below 5 calls/min and picks up the new close after the market day ends; polling faster would only spend calls on unchanged data.

```python
# backend/app/market/massive_source.py
import asyncio
import logging
from collections.abc import Iterable
from datetime import date, datetime, timedelta, timezone

import httpx

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)

BASE_URL = "https://api.massive.com"
SNAPSHOT_PATH = "/v2/snapshot/locale/us/markets/stocks/tickers"
GROUPED_PATH = "/v2/aggs/grouped/locale/us/market/stocks/{date}"


def _ns_to_datetime(ns: int | None) -> datetime:
    if not ns:
        return datetime.now(timezone.utc)
    return datetime.fromtimestamp(ns / 1e9, tz=timezone.utc)


def _pick_price(item: dict) -> float | None:
    for value in (
        (item.get("lastTrade") or {}).get("p"),
        (item.get("min") or {}).get("c"),
        (item.get("day") or {}).get("c"),
        (item.get("prevDay") or {}).get("c"),
    ):
        if value:
            return float(value)
    return None


class MassiveDataSource(MarketDataSource):
    def __init__(
        self,
        cache: PriceCache,
        api_key: str,
        poll_interval: float = 15.0,
        eod_refresh: float = 3600.0,
        max_backoff: float = 300.0,
        transport: httpx.AsyncBaseTransport | None = None,   # tests inject httpx.MockTransport
    ) -> None:
        super().__init__(cache)
        self._tickers: set[str] = set()
        self._poll_interval = poll_interval
        self._eod_refresh = eod_refresh
        self._max_backoff = max_backoff
        self._mode = "snapshot"
        self._eod_closes: dict[str, tuple[float, float, datetime]] = {}  # ticker -> (close, prev_close, ts)
        self._task: asyncio.Task | None = None
        self._client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=10.0,
            transport=transport,
        )

    # --- lifecycle --------------------------------------------------------

    async def start(self, tickers: Iterable[str]) -> None:
        self._tickers = set(tickers)
        self._task = asyncio.create_task(self._run(), name="massive-poller")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        await self._client.aclose()

    async def add_ticker(self, ticker: str) -> None:
        self._tickers.add(ticker)
        # In eod mode the grouped data already holds every ticker: price it now.
        if self._mode == "eod":
            self._write_eod(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        self._tickers.discard(ticker)
        self.cache.remove(ticker)

    def get_tickers(self) -> set[str]:
        return set(self._tickers)

    # --- polling loop -----------------------------------------------------

    async def _run(self) -> None:
        delay = 0.0
        while True:
            await asyncio.sleep(delay)
            try:
                if self._mode == "snapshot":
                    await self._poll_snapshot()
                    delay = self._poll_interval
                else:
                    await self._poll_eod()
                    delay = self._eod_refresh
            except httpx.HTTPStatusError as exc:
                status = exc.response.status_code
                if status == 403 and self._mode == "snapshot":
                    log.warning("Massive plan has no snapshot access; using end-of-day prices")
                    self._mode = "eod"
                    delay = 0.0
                elif status == 429:
                    delay = min(max(delay, self._poll_interval) * 2, self._max_backoff)
                    log.warning("Massive rate limit hit; next poll in %.0fs", delay)
                else:
                    log.error("Massive returned HTTP %s", status)
                    delay = self._poll_interval
            except (httpx.TransportError, ValueError, KeyError) as exc:
                log.error("Massive poll failed: %s", exc)
                delay = self._poll_interval

    async def _poll_snapshot(self) -> None:
        tickers = sorted(self._tickers)
        if not tickers:
            return
        resp = await self._client.get(SNAPSHOT_PATH, params={"tickers": ",".join(tickers)})
        resp.raise_for_status()
        for item in resp.json().get("tickers", []):
            ticker = item.get("ticker")
            if ticker not in self._tickers:        # removed while the request was in flight
                continue
            price = _pick_price(item)
            reference = (item.get("prevDay") or {}).get("c") or price
            if price is None:
                continue
            ts = _ns_to_datetime((item.get("lastTrade") or {}).get("t") or item.get("updated"))
            self.cache.update(ticker, price, float(reference), ts)

    async def _poll_eod(self) -> None:
        """Find the two most recent trading days and cache every ticker's closes."""
        days: list[tuple[date, dict[str, float]]] = []
        day = datetime.now(timezone.utc).date()
        for attempt in range(10):                   # covers weekends and long holidays
            if len(days) == 2:
                break
            if attempt:
                await asyncio.sleep(12)             # stay under 5 calls/min
            closes = await self._grouped_daily(day)
            if closes:
                days.append((day, closes))
            day -= timedelta(days=1)
        if not days:
            return
        latest_day, latest = days[0]
        previous = days[1][1] if len(days) > 1 else latest
        ts = datetime.combine(latest_day, datetime.min.time(), timezone.utc) + timedelta(hours=21)
        self._eod_closes = {
            t: (c, previous.get(t, c), ts) for t, c in latest.items()
        }
        for ticker in self._tickers:
            self._write_eod(ticker)

    async def _grouped_daily(self, day: date) -> dict[str, float]:
        resp = await self._client.get(
            GROUPED_PATH.format(date=day.isoformat()), params={"adjusted": "true"}
        )
        resp.raise_for_status()
        return {bar["T"]: float(bar["c"]) for bar in resp.json().get("results", [])}

    def _write_eod(self, ticker: str) -> None:
        if ticker in self._eod_closes:
            close, prev_close, ts = self._eod_closes[ticker]
            self.cache.update(ticker, close, prev_close, ts)
```

Design notes:

- **`httpx` instead of the official `massive` client:** it is async (the official client is synchronous and would need `asyncio.to_thread`), and we need status codes to tell `403` (switch to EOD) from `429` (back off). The REST calls are two simple GETs.
- **First poll is immediate** so prices appear within a second or two of startup.
- **Unknown tickers** are simply absent from the response; their price stays `null` and trades are rejected, as PLAN.md requires.
- **Errors keep the last good prices** in the cache. The SSE stream keeps sending them.
- **Rate limiting** doubles the delay on `429` up to `max_backoff`, and returns to `poll_interval` after the next success.
- **EOD mode at startup** walks back from today up to 10 days, waiting 12 s between calls. On a Monday this takes about 4 calls (Mon, Sun, Sat, Fri, Thu → ~1 minute before prices appear). Acceptable for a plan that only offers end-of-day data; the simulator is recommended for a live demo.
- **SSE timestamps** for Massive are the trade time, so they can be up to 15 minutes old on delayed plans.

---

## 9. App wiring

### Startup and shutdown

```python
# backend/app/main.py
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.database import init_db, get_watchlist_tickers, get_position_tickers
from app.market import PriceCache, create_market_data_source
from app.market.stream import router as stream_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()                                       # PLAN.md §7: before any background task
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
```

Route handlers get them through small dependencies:

```python
from fastapi import Request

def get_price_cache(request: Request) -> PriceCache:
    return request.app.state.price_cache

def get_market_source(request: Request) -> MarketDataSource:
    return request.app.state.market_source
```

### Using the cache in a trade

```python
entry = cache.get(ticker)
if entry is None:
    raise TradeRejected("No price available for " + ticker)       # -> 400
fill_price = round(entry.price, 2)
```

### SSE stream

```python
# backend/app/market/stream.py
import asyncio
import json

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

router = APIRouter()
TICK_SECONDS = 0.5


@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache = request.app.state.price_cache

    async def events():
        yield "retry: 2000\n\n"                    # browser reconnect delay
        while True:
            if await request.is_disconnected():
                break
            prices = [p.to_dict() for p in sorted(cache.get_all().values(), key=lambda p: p.ticker)]
            yield f"data: {json.dumps({'prices': prices})}\n\n"
            await asyncio.sleep(TICK_SECONDS)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```

- The first event is sent immediately on connect and has the same format as every other event, so reconnecting clients need no special handling (PLAN.md §6).
- Every tick sends all priced tickers, even with Massive where prices change only every 15 s. The frontend flashes only when a ticker's price actually differs from the last one it received, so repeats are harmless.
- A ticker with no price yet is simply absent from the event.

---

## 10. Testing

Contract tests run against both implementations with the same assertions (async tests use `pytest-asyncio` with `asyncio_mode = "auto"`):

```python
# backend/tests/market/test_contract.py
import asyncio
import httpx
import pytest

from app.market import PriceCache
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource


def massive_transport(request: httpx.Request) -> httpx.Response:
    tickers = request.url.params["tickers"].split(",")
    return httpx.Response(200, json={
        "status": "OK",
        "tickers": [{"ticker": t, "lastTrade": {"p": 100.0, "t": 0}, "prevDay": {"c": 99.0}} for t in tickers],
    })


@pytest.fixture(params=["simulator", "massive"])
def source(request):
    cache = PriceCache()
    if request.param == "simulator":
        return SimulatorDataSource(cache, update_interval=0.01, seed=42)
    return MassiveDataSource(cache, api_key="test", poll_interval=0.01,
                             transport=httpx.MockTransport(massive_transport))


async def test_prices_appear_and_removed_tickers_disappear(source):
    await source.start({"AAPL", "MSFT"})
    await asyncio.sleep(0.05)
    assert source.cache.get_price("AAPL") is not None

    await source.add_ticker("PYPL")
    await asyncio.sleep(0.05)
    assert source.cache.get_price("PYPL") is not None

    await source.remove_ticker("AAPL")
    assert source.cache.get("AAPL") is None
    assert source.get_tickers() == {"MSFT", "PYPL"}
    await source.stop()
```

Massive-specific tests (all with `httpx.MockTransport`, no network):

- Price fallback order: `lastTrade.p` missing or `0` → `min.c` → `day.c` → `prevDay.c`
- `reference_price` equals `prevDay.c`
- `403` on snapshot switches to EOD mode and prices come from Grouped Daily; weekends (empty results) are skipped
- `429` doubles the delay up to the cap, and success resets it
- `500` or a timeout keeps the previous cache entries
- A ticker absent from the response has no cache entry

Cache tests: `previous_price` equals the old `price`; the first update has `direction == "flat"`; `to_dict()` rounds to 2 decimals and ends timestamps with `Z`; `remove` deletes.

Ticker tests: `"aapl "` → `"AAPL"`, `"brk.b"` → `"BRK.B"`; `""`, `"TOOLONG"`, `"AB1"`, `"A.BCD"` raise `InvalidTickerError`.
