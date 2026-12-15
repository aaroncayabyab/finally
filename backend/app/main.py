"""FastAPI app: lifespan, routes, error format, background tasks and the static frontend.

Run with a single worker: the price cache and the data source live in this process.
    uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.deps import get_market_source, get_price_cache
from app.api.portfolio import router as portfolio_router
from app.api.watchlist import router as watchlist_router
from app.database import cleanup_snapshots, init_db, record_snapshot
from app.llm.router import router as chat_router
from app.market import PriceCache, create_market_data_source
from app.market.stream import router as stream_router
from app.services.portfolio import total_value
from app.services.pricing import priced_tickers

__all__ = ["app", "get_market_source", "get_price_cache", "lifespan"]

logger = logging.getLogger(__name__)

SNAPSHOT_INTERVAL = 60.0  # seconds between portfolio snapshots (PLAN §7)
CLEANUP_INTERVAL = 3600.0  # seconds between snapshot cleanups; the first runs at startup
STATIC_DIR = Path(__file__).resolve().parents[1] / "static"  # Next.js export, if built


# --- Background tasks -------------------------------------------------------------


async def run_periodically(
    name: str, interval: float, job: Callable[[], Awaitable[None] | None], first_delay: float
) -> None:
    """Run `job` every `interval` seconds until cancelled. An error is logged, never fatal."""
    await asyncio.sleep(first_delay)
    while True:
        try:
            result = job()
            if asyncio.iscoroutine(result):
                await result
        except Exception:
            logger.exception("Background task %s failed; will retry", name)
        await asyncio.sleep(interval)


def _snapshot_job(cache: PriceCache) -> Callable[[], None]:
    return lambda: record_snapshot(total_value(cache))


def _cleanup_job() -> None:
    removed = cleanup_snapshots()
    if removed:
        logger.info("Snapshot cleanup removed %d rows", removed)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(priced_tickers())
    app.state.price_cache = cache
    app.state.market_source = source
    tasks = [
        asyncio.create_task(
            run_periodically("snapshot", SNAPSHOT_INTERVAL, _snapshot_job(cache), SNAPSHOT_INTERVAL)
        ),
        asyncio.create_task(run_periodically("cleanup", CLEANUP_INTERVAL, _cleanup_job, 0)),
    ]
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task
        await source.stop()


app = FastAPI(title="FinAlly", lifespan=lifespan)


# --- Error format: {"detail": "<string>"} everywhere (PLAN §8) ---------------------


def _describe_validation_error(exc: RequestValidationError) -> str:
    parts = []
    for err in exc.errors():
        loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path")]
        msg = err.get("msg", "Invalid value")
        parts.append(f"{'.'.join(loc)}: {msg}" if loc else msg)
    return "; ".join(parts) or "Invalid request"


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": _describe_validation_error(exc)})


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code, content={"detail": detail}, headers=exc.headers
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


# --- API routes ---------------------------------------------------------------------


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


app.include_router(stream_router)
app.include_router(portfolio_router)
app.include_router(watchlist_router)
app.include_router(chat_router)


# --- Static frontend, registered last so every API route wins -------------------------


def _static_file(path: str) -> Path | None:
    """The exported file for a URL path, trying `x`, `x.html` and `x/index.html`."""
    root = STATIC_DIR.resolve()
    candidates = [path, f"{path}.html", f"{path}/index.html"] if path else ["index.html"]
    for candidate in candidates:
        file = (root / candidate).resolve()
        if file.is_relative_to(root) and file.is_file():
            return file
    return None


@app.get("/{path:path}", include_in_schema=False)
async def frontend(path: str) -> FileResponse:
    if path == "api" or path.startswith("api/"):
        raise StarletteHTTPException(status_code=404, detail="Not Found")
    file = _static_file(path.strip("/"))
    if file is None:
        file = _static_file("")  # SPA fallback: unknown paths load the app
    if file is None:
        raise StarletteHTTPException(status_code=404, detail="Frontend not built")
    return FileResponse(file)
