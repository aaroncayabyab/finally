# backend/app/market/models.py
"""The price record stored in the cache and sent over SSE."""

from dataclasses import dataclass
from datetime import UTC, datetime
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
        """Compares the unrounded prices, so it can be "up" or "down" while both
        prices round to the same cents. Clients should flash on a change in the
        displayed (rounded) price, not on this field alone (PLAN.md §10)."""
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
    """ISO 8601 UTC with milliseconds and a Z suffix: 2026-12-11T15:30:00.500Z.

    Aware datetimes are converted to UTC; naive ones are taken to be UTC already.
    """
    ts = ts.replace(tzinfo=UTC) if ts.tzinfo is None else ts.astimezone(UTC)
    return ts.isoformat(timespec="milliseconds").replace("+00:00", "Z")
