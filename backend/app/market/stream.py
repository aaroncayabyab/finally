# backend/app/market/stream.py
"""GET /api/stream/prices: one SSE event per price tick with every priced ticker."""

import asyncio
import json
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from weakref import WeakKeyDictionary

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from .cache import PriceCache
from .models import PriceUpdate

router = APIRouter()

POLL_SECONDS = 0.05  # how often a stream checks the cache for a new tick
KEEPALIVE_SECONDS = 15.0  # comment sent when nothing changed for this long
RETRY_MS = 2000
KEEPALIVE = ": keep-alive\n\n"

# The last serialized event per cache, shared by every connected stream. All stream
# generators run on the one event loop, so the memo needs no lock.
_events: WeakKeyDictionary[PriceCache, tuple[int, str]] = WeakKeyDictionary()


def format_prices_event(prices: Mapping[str, PriceUpdate]) -> str:
    """One SSE `data:` event holding the full current state, sorted by ticker."""
    rows = [entry.to_dict() for _, entry in sorted(prices.items())]
    return f"data: {json.dumps({'prices': rows}, separators=(',', ':'))}\n\n"


def current_event(cache: PriceCache) -> tuple[int, str]:
    """The serialized full-state event for the cache's current version, built once per version."""
    memo = _events.get(cache)
    if memo is None or memo[0] != cache.version:
        version, prices = cache.snapshot()
        memo = (version, format_prices_event(prices))
        _events[cache] = memo
    return memo


async def price_events(
    cache: PriceCache,
    is_disconnected: Callable[[], Awaitable[bool]],
    poll_interval: float = POLL_SECONDS,
    keepalive: float = KEEPALIVE_SECONDS,
) -> AsyncIterator[str]:
    """Yield the full state immediately, then again each time the cache changes.

    Driven by the cache version rather than a timer of its own, so every simulator
    tick (and every Massive poll) produces exactly one event, with no repeats or
    skips. The version is read without copying the cache, and the event for each
    version is built once and shared by every stream (`current_event`). When
    nothing changes for `keepalive` seconds, an SSE comment keeps proxies from
    closing the idle connection; EventSource ignores it.

    `is_disconnected` is the loop's stop check: the route passes one that is also true
    once the server is shutting down, so open streams end and uvicorn can stop at once.
    """
    loop = asyncio.get_running_loop()
    yield f"retry: {RETRY_MS}\n\n"  # browser reconnect delay
    sent_version: int | None = None
    last_sent = loop.time()
    while not await is_disconnected():
        if cache.version != sent_version:
            sent_version, event = current_event(cache)
            last_sent = loop.time()
            yield event
        elif loop.time() - last_sent >= keepalive:
            last_sent = loop.time()
            yield KEEPALIVE
        await asyncio.sleep(poll_interval)


@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    # A threading.Event set by the lifespan's signal handler (app.main.chain_shutdown_signals)
    shutting_down = getattr(request.app.state, "shutting_down", None)

    async def should_stop() -> bool:
        if shutting_down is not None and shutting_down.is_set():
            return True
        return await request.is_disconnected()

    return StreamingResponse(
        price_events(cache, should_stop),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
