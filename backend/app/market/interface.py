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
