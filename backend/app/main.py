"""FastAPI app: lifespan wiring of the database and market data (PLAN.md §3, §6, §7).

Run with a single worker: the price cache and the data source live in this process.
    uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
"""

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request

from app.api import api_not_found, api_router
from app.api.errors import install_error_handlers
from app.database import init_db
from app.market import MarketDataSource, PriceCache, create_market_data_source
from app.market.stream import router as stream_router
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(await asyncio.to_thread(priced_tickers))
    app.state.price_cache = cache
    app.state.market_source = source
    app.state.portfolio = Portfolio(cache, source)  # its lock belongs to the running loop
    try:
        yield
    finally:
        await source.stop()


def create_app(static_dir: Path | None = None) -> FastAPI:
    """Build the app: error handlers, then the API routes, then the /api JSON 404 last."""
    app = FastAPI(title="FinAlly", lifespan=lifespan)
    install_error_handlers(app)
    app.include_router(stream_router)
    app.include_router(api_router)
    app.include_router(api_not_found)  # after every API route, so real routes win
    return app


app = create_app()


# Dependencies for route handlers
def get_price_cache(request: Request) -> PriceCache:
    return request.app.state.price_cache


def get_market_source(request: Request) -> MarketDataSource:
    return request.app.state.market_source
