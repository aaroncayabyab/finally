import httpx
import pytest

from app.main import app
from app.market import PriceCache
from app.services.pricing import priced_tickers
from tests.services.fakes import DEFAULT_PRICES, FakeSource


@pytest.fixture
async def source(db_path):
    """A fixed-price source over a fresh database, installed on the app (no lifespan)."""
    cache = PriceCache()
    src = FakeSource(cache, DEFAULT_PRICES)
    await src.start(priced_tickers())
    app.state.price_cache = cache
    app.state.market_source = src
    yield src
    del app.state.price_cache, app.state.market_source


@pytest.fixture
async def client(source):
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
