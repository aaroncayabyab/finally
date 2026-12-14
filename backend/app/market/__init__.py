# backend/app/market/__init__.py
"""Market data: one interface, two sources (simulator, Massive), one shared price cache."""

from .cache import PriceCache
from .factory import create_market_data_source
from .interface import MarketDataSource
from .models import PriceUpdate
from .tickers import InvalidTickerError, normalize_ticker

__all__ = [
    "InvalidTickerError",
    "MarketDataSource",
    "PriceCache",
    "PriceUpdate",
    "create_market_data_source",
    "normalize_ticker",
]
