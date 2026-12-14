# backend/app/market/stream.py
"""GET /api/stream/prices: one SSE event per price tick with every priced ticker."""

import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .cache import PriceCache
from .models import PriceUpdate

router = APIRouter()

POLL_SECONDS = 0.05  # how often a stream checks the cache for a new tick
KEEPALIVE_SECONDS = 15.0  # comment sent when nothing changed for this long
RETRY_MS = 2000
KEEPALIVE = ": keep-alive\n\n"


def format_prices_event(prices: Mapping[str, PriceUpdate]) -> str:
    """One SSE `data:` event holding the full current state, sorted by ticker."""
    rows = [entry.to_dict() for _, entry in sorted(prices.items())]
    return f"data: {json.dumps({'prices': rows}, separators=(',', ':'))}\n\n"


async def price_events(
    cache: PriceCache,
    is_disconnected: Callable[[], Awaitable[bool]],
    poll_interval: float = POLL_SECONDS,
    keepalive: float = KEEPALIVE_SECONDS,
) -> AsyncIterator[str]:
    """Yield the full state immediately, then again each time the cache changes.

    Driven by the cache version rather than a timer of its own, so every simulator
    tick (and every Massive poll) produces exactly one event, with no repeats or
    skips. When nothing changes for `keepalive` seconds, an SSE comment keeps
    proxies from closing the idle connection; EventSource ignores it.
    """
    loop = asyncio.get_running_loop()
    yield f"retry: {RETRY_MS}\n\n"  # browser reconnect delay
    sent_version: int | None = None
    last_sent = loop.time()
    while not await is_disconnected():
        version, prices = cache.snapshot()
        if version != sent_version:
            sent_version = version
            last_sent = loop.time()
            yield format_prices_event(prices)
        elif loop.time() - last_sent >= keepalive:
            last_sent = loop.time()
            yield KEEPALIVE
        await asyncio.sleep(poll_interval)


@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    return StreamingResponse(
        price_events(cache, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
