import pytest

from app.market import PriceCache
from app.services.pricing import priced_tickers
from tests.services.fakes import DEFAULT_PRICES, FakeSource


@pytest.fixture
async def market(db_path):
    """(cache, source) over a fresh database, pricing the default watchlist."""
    cache = PriceCache()
    source = FakeSource(cache, DEFAULT_PRICES)
    await source.start(priced_tickers())
    return cache, source
