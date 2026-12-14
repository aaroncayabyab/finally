# backend/app/market/factory.py
"""Choose the market data source from the environment (PLAN.md §5)."""

import logging
import os

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)


def create_market_data_source(cache: PriceCache) -> MarketDataSource:
    """Massive if MASSIVE_API_KEY is set and non-blank, otherwise the simulator."""
    api_key = os.environ.get("MASSIVE_API_KEY", "").strip()
    if api_key:
        from .massive_source import MassiveDataSource

        log.info("Market data source: Massive REST API")
        return MassiveDataSource(cache, api_key=api_key)

    from .simulator import SimulatorDataSource

    log.info("Market data source: built-in simulator")
    return SimulatorDataSource(cache)
