"""A deterministic market source: fixed prices, set by the test."""

from collections.abc import Iterable

from app.market import MarketDataSource, PriceCache


class FakeSource(MarketDataSource):
    """Prices a ticker at `prices[ticker]` when added; tickers without one stay unpriced."""

    name = "fake"

    def __init__(self, cache: PriceCache, prices: dict[str, float] | None = None) -> None:
        super().__init__(cache)
        self.prices = dict(prices or {})
        self._tickers: set[str] = set()

    async def start(self, tickers: Iterable[str]) -> None:
        for ticker in tickers:
            await self.add_ticker(ticker)

    async def stop(self) -> None:
        pass

    async def add_ticker(self, ticker: str) -> None:
        if ticker in self._tickers:
            return
        self._tickers.add(ticker)
        if ticker in self.prices:
            self.cache.update(ticker, self.prices[ticker], self.prices[ticker])

    async def remove_ticker(self, ticker: str) -> None:
        self._tickers.discard(ticker)
        self.cache.remove(ticker)

    def get_tickers(self) -> set[str]:
        return set(self._tickers)

    def set_price(self, ticker: str, price: float) -> None:
        """Move a priced ticker's price, keeping its reference price."""
        self.prices[ticker] = price
        entry = self.cache.get(ticker)
        self.cache.update(ticker, price, entry.reference_price if entry else price)


DEFAULT_PRICES = {
    "AAPL": 190.0,
    "GOOGL": 175.0,
    "MSFT": 420.0,
    "AMZN": 185.0,
    "TSLA": 250.0,
    "NVDA": 900.0,
    "META": 500.0,
    "JPM": 200.0,
    "V": 280.0,
    "NFLX": 650.0,
    "PYPL": 70.0,
}
