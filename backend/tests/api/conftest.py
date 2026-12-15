# backend/tests/api/conftest.py
"""Fixtures shared by every HTTP API test: a running app, a client and a frozen price cache."""

import httpx
import pytest

from app.main import app, lifespan
from app.market import PriceCache


@pytest.fixture
async def running_app(db_path, monkeypatch):
    """The module app with its lifespan running on the simulator and a fresh database."""
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app


@pytest.fixture
async def client(running_app):
    """An in-process client. Unhandled errors come back as responses, not exceptions."""
    transport = httpx.ASGITransport(app=running_app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest.fixture
async def frozen_cache(running_app) -> PriceCache:
    """Stop the simulator so tests set exact prices with cache.update(...).

    A stopped simulator still adds and removes tickers synchronously, so the priced set
    keeps following the watchlist and positions.
    """
    await running_app.state.market_source.stop()
    return running_app.state.price_cache
