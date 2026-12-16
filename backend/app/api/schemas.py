# backend/app/api/schemas.py
"""Request models shared by the HTTP routes and the chat executor (PLAN.md §8)."""

from collections.abc import Iterable, Mapping
from decimal import Decimal
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from app.market import normalize_ticker
from app.services.trading import MAX_QUANTITY, Side

__all__ = [
    "MAX_CHAT_MESSAGE_LENGTH",
    "ChatRequest",
    "Side",
    "Ticker",
    "TradeRequest",
    "WatchlistAddRequest",
    "flatten_validation_errors",
]

# Locations FastAPI prefixes to request validation errors; dropped from the field name.
_LOCATIONS = ("body", "query", "path")

# The longest chat message, in characters after stripping (T-03-04). The UI's maxLength is
# never looser than this.
MAX_CHAT_MESSAGE_LENGTH = 2000


def flatten_validation_errors(errors: Iterable[Mapping[str, Any]]) -> str:
    """Join Pydantic errors as "field: message" with "; ", in field order (PLAN.md §8).

    Takes the `errors()` list of a RequestValidationError or a ValidationError. Shared by
    the 422 handler and the chat executor, which reports a bad LLM trade with it.
    """
    parts = []
    for err in errors:
        field = ".".join(
            str(p) for p in err["loc"] if p not in _LOCATIONS and not isinstance(p, int)
        )
        if err["type"] == "json_invalid":
            message = "Request body is not valid JSON"
        elif err["type"] == "missing" and not field:
            message = "Request body is required"
        else:
            message = str(err["msg"]).removeprefix("Value error, ")
        parts.append(f"{field}: {message}" if field else message)
    return "; ".join(parts)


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


class ChatRequest(BaseModel):
    """Send a chat message: {message}. Stripped, 1 to 2000 characters (PLAN.md §8)."""

    model_config = ConfigDict(extra="forbid")

    message: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_CHAT_MESSAGE_LENGTH),
    ]
