# backend/tests/market/test_stream.py
import asyncio
import json
from datetime import UTC, datetime

import pytest
from fastapi import FastAPI

from app.market import PriceCache, create_market_data_source
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource
from app.market.stream import KEEPALIVE, format_prices_event, price_events
from app.market.stream import router as stream_router
from tests.asgi import read_stream


@pytest.mark.parametrize(
    ("key", "expected"),
    [
        (None, SimulatorDataSource),
        ("", SimulatorDataSource),
        ("   ", SimulatorDataSource),
        ("abc", MassiveDataSource),
    ],
)
async def test_factory_chooses_by_env(monkeypatch, key, expected):
    if key is None:
        monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    else:
        monkeypatch.setenv("MASSIVE_API_KEY", key)
    source = create_market_data_source(PriceCache())
    assert type(source) is expected
    await source.stop()


def test_event_format_is_sorted_full_state():
    cache = PriceCache()
    ts = datetime(2026, 12, 11, 15, 30, tzinfo=UTC)
    cache.update("MSFT", 420.0, 420.0, ts)
    cache.update("AAPL", 190.0, 190.0, ts)
    cache.update("AAPL", 190.5, 190.0, ts)
    event = format_prices_event(cache.get_all())
    assert event.startswith("data: ") and event.endswith("\n\n")
    prices = json.loads(event[len("data: ") :])["prices"]
    assert [p["ticker"] for p in prices] == ["AAPL", "MSFT"]
    assert prices[0] == {
        "ticker": "AAPL",
        "price": 190.5,
        "previous_price": 190.0,
        "reference_price": 190.0,
        "direction": "up",
        "timestamp": "2026-12-11T15:30:00.000Z",
    }


def test_empty_cache_sends_empty_list():
    assert format_prices_event(PriceCache().get_all()) == 'data: {"prices":[]}\n\n'


def _disconnect_after(n_checks: int):
    checks = iter([False] * n_checks + [True])

    async def is_disconnected():
        return next(checks)

    return is_disconnected


async def test_stream_sends_state_immediately_then_stops_on_disconnect():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    gen = price_events(cache, _disconnect_after(3), poll_interval=0)
    events = [e async for e in gen]
    assert events[0] == "retry: 2000\n\n"
    assert len(events) == 2  # retry + the initial state; nothing changed afterwards
    assert '"AAPL"' in events[1]


async def test_one_event_per_cache_change_with_no_repeats():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    events: list[str] = []

    async def consume():
        async for event in price_events(cache, _disconnect_after(1000), poll_interval=0.001):
            events.append(event)

    task = asyncio.create_task(consume())
    for price in (190.1, 190.2, 190.3):
        await asyncio.sleep(0.02)
        cache.update("AAPL", price, 190.0)
    await asyncio.sleep(0.02)
    cache.remove("AAPL")  # a removal is a change too
    await asyncio.sleep(0.02)
    task.cancel()

    data = [json.loads(e[len("data: ") :])["prices"] for e in events if e.startswith("data: ")]
    assert [rows[0]["price"] if rows else None for rows in data] == [
        190.0,
        190.1,
        190.2,
        190.3,
        None,
    ]


async def test_keepalive_comment_when_nothing_changes():
    cache = PriceCache()
    events = [
        e async for e in price_events(cache, _disconnect_after(4), poll_interval=0, keepalive=0)
    ]
    assert events[:2] == ["retry: 2000\n\n", 'data: {"prices":[]}\n\n']
    assert events[2:] == [KEEPALIVE] * 3
    assert KEEPALIVE.startswith(":")  # an SSE comment: EventSource ignores it


async def test_route_serves_sse_from_app_state():
    app = FastAPI()
    app.include_router(stream_router)
    app.state.price_cache = PriceCache()
    app.state.price_cache.update("AAPL", 190.0, 190.0)

    status, headers, chunks = await read_stream(app, "/api/stream/prices", chunks_wanted=2)

    assert status == 200
    assert headers["content-type"].startswith("text/event-stream")
    assert headers["cache-control"] == "no-cache"
    assert headers["x-accel-buffering"] == "no"
    assert chunks[0] == "retry: 2000\n\n"
    assert json.loads(chunks[1][len("data: ") :])["prices"][0]["ticker"] == "AAPL"
