# backend/app/market/cache.py
"""In-memory latest price per ticker. One writer (the data source), many readers."""

import threading
from datetime import UTC, datetime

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
                timestamp=timestamp or datetime.now(UTC),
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

    def snapshot(self) -> tuple[int, dict[str, PriceUpdate]]:
        """The version and a copy of every entry, read together under the lock."""
        with self._lock:
            return self._version, dict(self._prices)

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
