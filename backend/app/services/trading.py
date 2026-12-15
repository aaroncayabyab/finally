"""Market order execution shared by the trade endpoint and the AI chat (PLAN.md §8)."""

import logging
import math

from app.database import TradeRejected, apply_trade, record_snapshot
from app.market import InvalidTickerError, MarketDataSource, PriceCache, normalize_ticker
from app.services.portfolio import total_value
from app.services.pricing import sync_priced_tickers

logger = logging.getLogger(__name__)

SIDES = ("buy", "sell")
MAX_DECIMALS = 4

__all__ = ["TradeRejected", "TradeValidationError", "execute_trade", "validate_trade"]


class TradeValidationError(ValueError):
    """Malformed trade input: bad ticker, side or quantity. The API maps it to 422."""


def validate_trade(ticker: object, side: object, quantity: object) -> tuple[str, str, float]:
    """Normalize and validate trade input, or raise TradeValidationError."""
    try:
        norm_ticker = normalize_ticker(ticker)  # type: ignore[arg-type]
    except InvalidTickerError as exc:
        raise TradeValidationError(str(exc)) from exc

    norm_side = side.strip().lower() if isinstance(side, str) else side
    if norm_side not in SIDES:
        raise TradeValidationError(f"Invalid side: {side!r} (expected 'buy' or 'sell')")

    if isinstance(quantity, bool) or not isinstance(quantity, int | float):
        raise TradeValidationError(f"Invalid quantity: {quantity!r}")
    qty = float(quantity)
    if not math.isfinite(qty) or qty <= 0:
        raise TradeValidationError("Quantity must be greater than 0")
    scaled = qty * 10**MAX_DECIMALS
    if abs(scaled - round(scaled)) > 1e-6:
        raise TradeValidationError(f"Quantity can have at most {MAX_DECIMALS} decimal places")
    return norm_ticker, norm_side, round(qty, MAX_DECIMALS)


async def execute_trade(
    ticker: object,
    side: object,
    quantity: object,
    cache: PriceCache,
    source: MarketDataSource,
) -> dict:
    """Fill a market order at the cached price and return the POST /trade response.

    Raises TradeValidationError (422) for malformed input and TradeRejected (400) for
    insufficient cash or shares, or when the ticker has no cached price.
    """
    norm_ticker, norm_side, qty = validate_trade(ticker, side, quantity)
    entry = cache.get(norm_ticker)
    if entry is None:
        raise TradeRejected(f"No price available for {norm_ticker}")
    fill_price = round(entry.price, 2)

    result = apply_trade(norm_ticker, norm_side, qty, fill_price)
    result["quantity"] = round(result["quantity"], MAX_DECIMALS)
    result["cash_balance"] = round(result["cash_balance"], 2)

    # After the commit: a snapshot (PLAN §7), and stop pricing a ticker whose position
    # closed and is not watched (MARKET_DATA_SUMMARY §10). Neither may undo the trade.
    try:
        record_snapshot(total_value(cache))
    except Exception:
        logger.exception("Snapshot after trade failed")
    if norm_side == "sell":
        try:
            await sync_priced_tickers(source)
        except Exception:
            logger.exception("Syncing priced tickers after a sell failed")
    return result
