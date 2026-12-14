# backend/app/market/stream.py
"""GET /api/stream/prices: one SSE event per tick with every priced ticker."""
import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .cache import PriceCache

router = APIRouter()

TICK_SECONDS = 0.5
RETRY_MS = 2000


def format_prices_event(cache: PriceCache) -> str:
    """One SSE `data:` event holding the full current state, sorted by ticker."""
    prices = [entry.to_dict() for _, entry in sorted(cache.get_all().items())]
    return f"data: {json.dumps({'prices': prices}, separators=(',', ':'))}\n\n"


async def price_events(
    cache: PriceCache,
    is_disconnected: Callable[[], Awaitable[bool]],
    interval: float = TICK_SECONDS,
) -> AsyncIterator[str]:
    """Yield the full state immediately, then again every `interval` seconds until disconnect."""
    yield f"retry: {RETRY_MS}\n\n"  # browser reconnect delay
    while not await is_disconnected():
        yield format_prices_event(cache)
        await asyncio.sleep(interval)


@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    return StreamingResponse(
        price_events(cache, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
