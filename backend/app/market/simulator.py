# backend/app/market/simulator.py
"""Default market data source: correlated GBM prices with random events."""

import asyncio
import logging
import math
import random
from collections.abc import Iterable
from datetime import UTC, datetime

from .cache import PriceCache
from .interface import MarketDataSource
from .seeds import SECTORS, TickerParams, params_for

log = logging.getLogger(__name__)

TRADING_SECONDS_PER_YEAR = 252 * 6.5 * 3600
MIN_PRICE = 0.01
# The app runs market time 10x faster than real time, so the 5-minute sparkline
# window shows about as much movement as 50 real minutes (AAPL: ~0.6% rather
# than ~0.2%). Without it, a 2-5% event is 10-30x the normal range and turns
# every sparkline into a step. GBMSimulator itself defaults to real time.
DEMO_TIME_SCALE = 10.0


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
        time_scale: float = DEMO_TIME_SCALE,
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
                now = datetime.now(UTC)
                for ticker, price in self._sim.step().items():
                    self._write(ticker, price, now)
            except Exception:  # never let the task die
                log.exception("Simulator tick failed")

    def _write(self, ticker: str, price: float, ts: datetime | None = None) -> None:
        self.cache.update(ticker, price, self._sim.reference_price(ticker), ts)
