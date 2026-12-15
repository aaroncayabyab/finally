# backend/app/api/schemas.py
"""Request models shared by the HTTP routes and the chat executor (PLAN.md §8)."""

from decimal import Decimal
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

from app.market import normalize_ticker
from app.services.trading import MAX_QUANTITY, Side

__all__ = ["Side", "Ticker", "TradeRequest", "WatchlistAddRequest"]

# Strip, uppercase and validate: 1-5 letters with an optional class suffix (PLAN.md §6).
Ticker = Annotated[str, AfterValidator(normalize_ticker)]


class TradeRequest(BaseModel):
    """A market order: {ticker, quantity, side}. Quantity > 0 and at most MAX_QUANTITY
    (1,000,000,000), with at most 4 decimals."""

    model_config = ConfigDict(extra="forbid")

    ticker: Ticker
    side: Side
    quantity: float = Field(gt=0, le=MAX_QUANTITY, allow_inf_nan=False, strict=True)

    @field_validator("quantity")
    @classmethod
    def _four_decimals(cls, v: float) -> float:
        if Decimal(str(v)).as_tuple().exponent < -4:
            raise ValueError("Quantity can have at most 4 decimal places")
        return v

    @property
    def quantity_decimal(self) -> Decimal:
        """The quantity as an exact Decimal, for the trade rules."""
        return Decimal(str(self.quantity))


class WatchlistAddRequest(BaseModel):
    """Add a ticker to the watchlist: {ticker}."""

    ticker: Ticker
