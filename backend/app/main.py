"""FastAPI app: lifespan wiring of the database, market data, snapshots and chat (PLAN.md §6-9).

Run with a single worker: the price cache and the data source live in this process.
    uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1

FINALLY_DB_PATH sets the SQLite file and FINALLY_STATIC_DIR the frontend build directory.
Without a build (no index.html) the app serves the API only.
"""

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from app.api import api_not_found, api_router
from app.api.chat import router as chat_router
from app.api.errors import install_error_handlers
from app.api.headers import SecurityHeadersMiddleware
from app.database import init_db
from app.llm import create_llm_client
from app.market import PriceCache, create_market_data_source
from app.market.stream import router as stream_router
from app.services.chat import ChatService
from app.services.portfolio import Portfolio
from app.services.pricing import priced_tickers
from app.tasks import run_periodic

log = logging.getLogger(__name__)

# PLAN.md §7: a snapshot every 60 seconds; cleanup at startup and then every hour. Read at
# lifespan start, so tests can shrink them with monkeypatch.
SNAPSHOT_SECONDS = 60.0
CLEANUP_SECONDS = 3600.0

_BACKEND_ROOT = Path(__file__).resolve().parents[1]  # /app in Docker, <repo>/backend locally


def resolve_static_dir() -> Path | None:
    """FINALLY_STATIC_DIR if set; else /app/static (Docker, PLAN.md §11) or frontend/out."""
    configured = os.environ.get("FINALLY_STATIC_DIR", "").strip()
    if configured:
        return Path(configured)
    for candidate in (_BACKEND_ROOT / "static", _BACKEND_ROOT.parent / "frontend" / "out"):
        if candidate.is_dir():
            return candidate
    return None


def configure_logging() -> None:
    """Send INFO logs from app.* loggers to stderr. Idempotent.

    Uvicorn configures only its own loggers, so without a handler here app INFO lines
    (database path, market source, frontend choice) are dropped. propagate stays True so
    pytest's caplog still captures them.
    """
    logger = logging.getLogger("app")
    if logger.handlers:
        return
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s - %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(await asyncio.to_thread(priced_tickers))
    app.state.price_cache = cache
    app.state.market_source = source
    portfolio = Portfolio(cache, source)  # its lock belongs to the running loop
    app.state.portfolio = portfolio
    app.state.chat_service = ChatService(portfolio, create_llm_client())  # PLAN.md §9
    tasks = [
        asyncio.create_task(
            run_periodic(portfolio.record_snapshot, SNAPSHOT_SECONDS, run_immediately=False),
            name="snapshot-recorder",
        ),
        asyncio.create_task(
            run_periodic(portfolio.cleanup_snapshots, CLEANUP_SECONDS, run_immediately=True),
            name="snapshot-cleanup",
        ),
    ]
    app.state.background_tasks = tasks
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)  # stopped before the source
        await source.stop()


def create_app(static_dir: Path | None = None) -> FastAPI:
    """Build the app: error handlers, the API routes, the /api JSON 404, then the frontend.

    The frontend check runs once, here: a build added while the server runs is served
    only after a restart.
    """
    configure_logging()
    app = FastAPI(title="FinAlly", lifespan=lifespan)
    install_error_handlers(app)
    app.add_middleware(SecurityHeadersMiddleware)
    app.include_router(stream_router)
    app.include_router(api_router)
    app.include_router(chat_router)  # not in api_router: see app/api/chat.py
    app.include_router(api_not_found)  # after every API route, so real routes win

    directory = static_dir if static_dir is not None else resolve_static_dir()
    # app.frontend raises at creation when the directory is missing, so check first.
    if directory is not None and (directory / "index.html").is_file():
        app.frontend("/", directory=directory)
        log.info("Serving frontend from %s", directory)
    else:
        log.info("No frontend build at %s; serving the API only", directory)
    return app


app = create_app()
