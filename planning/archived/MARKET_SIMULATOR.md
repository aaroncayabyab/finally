# Market Simulator Design

How FinAlly simulates live stock prices when no `MASSIVE_API_KEY` is set. The simulator is the default data source: it needs no network or API key, ticks every 500 ms and looks like a live market.

It implements the `MarketDataSource` interface from [MARKET_INTERFACE.md](MARKET_INTERFACE.md) and writes to the shared `PriceCache`. Requirements come from [PLAN.md](../PLAN.md) §6.

---

## 1. Requirements

| Requirement (PLAN.md §6) | How it is met |
|---|---|
| Geometric Brownian motion, configurable drift and volatility per ticker | §3, per-ticker `mu` and `sigma` in `seeds.py` |
| Updates at ~500 ms | `update_interval = 0.5` |
| Correlated moves (tech moves together) | Market + sector factor model, §4 |
| Occasional 2-5% "events" | Random jumps, §5 |
| Realistic seed prices | `SEED_PRICES` table, §6 |
| Any valid ticker accepted, with a seed derived deterministically from the symbol | SHA-256 of the symbol, §6 |
| New ticker priced immediately | `add_ticker` writes to the cache before returning |
| `reference_price` = price at session start | The ticker's first price this session |
| Prices restart from seeds after a backend restart | No price state is persisted |
| In-process background task | One `asyncio` task |

---

## 2. Code structure

```
backend/app/market/
├── seeds.py        # TickerParams, SEED_PRICES, SECTORS, params_for(ticker)
└── simulator.py    # GBMSimulator (pure math) + SimulatorDataSource (async adapter)
```

Two layers, kept apart so the math is testable without `asyncio` or timing:

| Class | Knows about | Responsibility |
|---|---|---|
| `GBMSimulator` | Numbers only | Holds current prices; `step()` advances every ticker by one tick. Synchronous and deterministic for a given `seed` |
| `SimulatorDataSource` | `PriceCache`, `asyncio` | Runs `step()` every `update_interval` seconds and writes the results to the cache; implements `MarketDataSource` |

Only the standard library is used (`random`, `math`, `hashlib`); no NumPy. Even 100 tickers take microseconds per tick.

---

## 3. Price model: geometric Brownian motion

Each tick, every price moves by

```
S(t+Δt) = S(t) · exp( (μ − σ²/2)·Δt + σ·√Δt·Z )
```

| Symbol | Meaning |
|---|---|
| `S` | Price |
| `μ` (`mu`) | Annual drift, e.g. `0.05` = +5% a year |
| `σ` (`sigma`) | Annual volatility, e.g. `0.25` = 25% |
| `Δt` | Tick length in **years of trading time** |
| `Z` | Standard normal shock, correlated across tickers (§4) |

Why GBM: prices stay positive, moves are proportional to price (a $500 stock moves more dollars than a $50 one), and the parameters mean the same thing as the volatility figures quoted for real stocks.

### Time scale

A trading year is 252 days × 6.5 hours = 5,896,800 seconds. A 0.5 s tick is therefore

```
Δt = 0.5 / 5,896,800 ≈ 8.48e-8 years
```

For AAPL (`σ = 0.25`, ~$190) a typical tick moves `0.25 · √8.48e-8 ≈ 0.0073%`, about 1-2 cents. Most ticks change the displayed price, so flashes happen continuously, and over an hour the typical move is about 0.6%, which looks like a real market. Sparklines auto-scale their y-axis, so small moves still read clearly.

`time_scale` (default `1.0`) multiplies `Δt` to make the market livelier for demos: `time_scale=10` makes an hour look like ten.

---

## 4. Correlation: market and sector factors

Each ticker's shock mixes a market-wide factor, a sector factor and its own noise:

```
Z_i = β_m · M  +  β_s · F_sector(i)  +  √(1 − β_m² − β_s²) · ε_i
```

`M`, every `F_sector` and every `ε_i` are independent standard normals drawn fresh each tick. The weights make each `Z_i` exactly standard normal, so `σ` keeps its meaning.

Resulting correlations:

| Pair | Correlation | With defaults |
|---|---|---|
| Same sector | `β_m² + β_s²` | 0.25 + 0.36 = **0.61** |
| Different sectors | `β_m²` | **0.25** |

| Sector | `β_m` | `β_s` | Tickers |
|---|---|---|---|
| `tech` | 0.5 | 0.6 | AAPL, GOOGL, MSFT, AMZN, NVDA, META, NFLX |
| `finance` | 0.5 | 0.6 | JPM, V |
| `auto` | 0.5 | 0.6 | TSLA |
| `other` | 0.5 | 0.0 | Any ticker not in the seed table |

Why a factor model instead of a correlation matrix with Cholesky decomposition: tickers are added and removed at runtime. With factors, adding a ticker means adding one entry; nothing is recomputed, and there is no matrix that can stop being positive definite. It also needs no NumPy.

---

## 5. Events

Each tick, each ticker has a small chance of a sudden jump:

- Probability `event_probability = 0.0005` per ticker per tick. With 10 tickers at 2 ticks/second that is one event about every 100 seconds somewhere on the watchlist, and about one every 17 minutes per ticker.
- Size uniform between 2% and 5%, up or down with equal chance.
- Applied multiplicatively after the GBM step: `S ← S · (1 ± size)`.
- Affects only that ticker (company news, not market news).

---

## 6. Seed prices and parameters

```python
# backend/app/market/seeds.py
import hashlib
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TickerParams:
    seed_price: float
    sigma: float          # annual volatility
    mu: float = 0.05      # annual drift
    sector: str = "other"


SEED_PRICES: dict[str, TickerParams] = {
    "AAPL":  TickerParams(190.00, 0.25, sector="tech"),
    "GOOGL": TickerParams(175.00, 0.28, sector="tech"),
    "MSFT":  TickerParams(420.00, 0.22, sector="tech"),
    "AMZN":  TickerParams(185.00, 0.30, sector="tech"),
    "NVDA":  TickerParams(140.00, 0.50, sector="tech"),
    "META":  TickerParams(580.00, 0.35, sector="tech"),
    "NFLX":  TickerParams(110.00, 0.35, sector="tech"),
    "TSLA":  TickerParams(250.00, 0.55, sector="auto"),
    "JPM":   TickerParams(220.00, 0.20, sector="finance"),
    "V":     TickerParams(290.00, 0.18, sector="finance"),
}

# Factor loadings per sector: (beta_market, beta_sector)
SECTORS: dict[str, tuple[float, float]] = {
    "tech":    (0.5, 0.6),
    "finance": (0.5, 0.6),
    "auto":    (0.5, 0.6),
    "other":   (0.5, 0.0),
}

_MIN_PRICE, _MAX_PRICE = 10.0, 500.0
_MIN_SIGMA, _MAX_SIGMA = 0.20, 0.60


def _unit(digest: bytes, offset: int) -> float:
    """A float in [0, 1) from 8 bytes of a digest."""
    return int.from_bytes(digest[offset:offset + 8], "big") / 2**64


def params_for(ticker: str) -> TickerParams:
    """Known tickers use the table; any other ticker gets parameters derived from its symbol."""
    if ticker in SEED_PRICES:
        return SEED_PRICES[ticker]
    digest = hashlib.sha256(ticker.encode()).digest()
    # Log-uniform price between $10 and $500, so cheap and expensive stocks are equally likely
    price = _MIN_PRICE * (_MAX_PRICE / _MIN_PRICE) ** _unit(digest, 0)
    sigma = _MIN_SIGMA + (_MAX_SIGMA - _MIN_SIGMA) * _unit(digest, 8)
    return TickerParams(seed_price=round(price, 2), sigma=round(sigma, 2))
```

- **Deterministic:** `params_for("PYPL")` returns the same price after every restart, on every machine. Python's built-in `hash()` must **not** be used: it is randomized per process (`PYTHONHASHSEED`).
- Seed prices are approximate late-2026 levels and only need to look plausible. Edit the table freely; tests should not depend on exact values except through `params_for`.

---

## 7. `GBMSimulator`

```python
# backend/app/market/simulator.py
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
        self._reference: dict[str, float] = {}     # session-start price, kept after removal
        self._last_seen: dict[str, float] = {}     # last price of removed tickers

    # --- ticker set -------------------------------------------------------

    def add(self, ticker: str) -> float:
        """Start simulating a ticker and return its price. Re-adding resumes where it left off."""
        if ticker not in self._prices:
            params = params_for(ticker)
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
        """Advance every ticker by one tick. Returns the new prices."""
        market = self._rng.gauss(0.0, 1.0)
        sector_shocks: dict[str, float] = {}
        sqrt_dt = math.sqrt(self._dt)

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
```

Notes:

- **Re-adding a ticker** resumes from its last simulated price instead of jumping back to the seed, and keeps its original `reference_price`, so the daily change % stays meaningful within the session.
- **Precision:** prices are kept at full precision internally. Rounding to cents each tick would make low-volatility stocks stick at the same value; rounding happens on output (`PriceUpdate.to_dict`).
- **Floor:** `MIN_PRICE` guards against a run of negative events pushing a cheap stock to zero.
- **Determinism:** with `seed` set, the same sequence of `add`/`remove`/`step` calls gives identical prices, which the tests rely on. In the app `seed=None`, so each run differs.

---

## 8. `SimulatorDataSource`

The async adapter that implements `MarketDataSource`:

```python
class SimulatorDataSource(MarketDataSource):
    def __init__(
        self,
        cache: PriceCache,
        update_interval: float = 0.5,
        time_scale: float = 1.0,
        seed: int | None = None,
    ) -> None:
        super().__init__(cache)
        self._interval = update_interval
        # Δt stays tied to 0.5 s of market time even if tests tick faster
        self._sim = GBMSimulator(tick_seconds=0.5, time_scale=time_scale, seed=seed)
        self._task: asyncio.Task | None = None

    async def start(self, tickers: Iterable[str]) -> None:
        for ticker in tickers:
            self._write(ticker, self._sim.add(ticker))     # priced before the first tick
        self._task = asyncio.create_task(self._run(), name="market-simulator")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def add_ticker(self, ticker: str) -> None:
        if ticker not in self._sim.tickers:
            self._write(ticker, self._sim.add(ticker))     # PLAN.md: priced immediately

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
            except Exception:                                # never let the task die
                log.exception("Simulator tick failed")

    def _write(self, ticker: str, price: float, ts: datetime | None = None) -> None:
        self.cache.update(ticker, price, self._sim.reference_price(ticker), ts)
```

- All work happens on the event loop between `await`s, so `add_ticker`/`remove_ticker` can never interleave with a half-finished `step()`. No extra locking is needed.
- The first cache entry for a ticker has `previous_price == price`, so its direction is `"flat"` and the frontend does not flash it.
- Every write in one tick shares one timestamp, matching the "one event per tick" model of the SSE stream.

---

## 9. Tuning knobs

| Knob | Where | Default | Effect |
|---|---|---|---|
| `update_interval` | `SimulatorDataSource` | `0.5` s | Wall-clock time between ticks |
| `time_scale` | `SimulatorDataSource` | `1.0` | Market time per tick; >1 makes prices livelier |
| `sigma`, `mu` | `SEED_PRICES` | per ticker | Volatility and drift |
| `SECTORS` betas | `seeds.py` | 0.5 / 0.6 | Strength of market and sector co-movement |
| `event_probability` | `GBMSimulator` | `0.0005` | How often jumps happen |
| `event_range` | `GBMSimulator` | 2-5% | Jump size |

None of these are environment variables; PLAN.md keeps configuration to the three variables in §5. Change them in code if the demo needs it.

---

## 10. Tests

`backend/tests/market/test_simulator.py`, all using `GBMSimulator(seed=...)` and no sleeping except in the adapter tests:

**Seeds**
- `params_for("AAPL").seed_price == 190.0`
- `params_for("PYPL")` is identical across calls, and its price is within $10-$500 and its sigma within 0.20-0.60
- Different unknown tickers get different prices

**GBM math**
- Prices stay positive over 100,000 steps, including a ticker with `sigma = 2.0`
- With events off (`event_probability=0`) and `mu=0`, the sample standard deviation of `log(S(t+1)/S(t))` over many steps is within a few percent of `sigma·√Δt`, and the mean is within tolerance of `−σ²Δt/2`
- Same seed and same calls → identical price sequences; different seeds → different sequences

**Correlation**
- Over ~20,000 steps (events off), correlation of log returns: AAPL-MSFT ≈ 0.61, AAPL-JPM ≈ 0.25, AAPL-PYPL ≈ 0.25 (tolerance ±0.05)

**Events**
- With `event_probability=1.0` and `sigma` tiny, every step moves each price by 2-5% in absolute terms
- With `event_probability=0`, no single-tick move exceeds 1%

**Ticker set**
- `add` returns the seed price on first add; `reference_price` equals it
- `remove` then `add` resumes from the last price and keeps the original reference
- `step()` returns only current tickers

**Adapter (`SimulatorDataSource`, `update_interval=0.01`)**
- After `start({"AAPL"})`, the cache has AAPL before any tick has run
- `add_ticker("ZZZZ")` puts ZZZZ in the cache before returning
- `remove_ticker` removes the cache entry and later ticks do not bring it back
- After a few ticks, `cache.get("AAPL").previous_price` differs from the seed price
- `stop()` cancels the task and is safe to call twice
- Passes the shared contract tests in [MARKET_INTERFACE.md](MARKET_INTERFACE.md) §10
