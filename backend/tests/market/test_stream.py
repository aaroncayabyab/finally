# backend/tests/market/test_stream.py
import json
from datetime import datetime, timezone

import pytest

from app.market import PriceCache, create_market_data_source
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource
from app.market.stream import format_prices_event, price_events


@pytest.mark.parametrize(("key", "expected"), [(None, SimulatorDataSource), ("", SimulatorDataSource),
                                               ("   ", SimulatorDataSource), ("abc", MassiveDataSource)])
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
    ts = datetime(2026, 12, 11, 15, 30, tzinfo=timezone.utc)
    cache.update("MSFT", 420.0, 420.0, ts)
    cache.update("AAPL", 190.0, 190.0, ts)
    cache.update("AAPL", 190.5, 190.0, ts)
    event = format_prices_event(cache)
    assert event.startswith("data: ") and event.endswith("\n\n")
    prices = json.loads(event[len("data: "):])["prices"]
    assert [p["ticker"] for p in prices] == ["AAPL", "MSFT"]
    assert prices[0] == {
        "ticker": "AAPL", "price": 190.5, "previous_price": 190.0, "reference_price": 190.0,
        "direction": "up", "timestamp": "2026-12-11T15:30:00.000Z",
    }


def test_empty_cache_sends_empty_list():
    assert format_prices_event(PriceCache()) == 'data: {"prices":[]}\n\n'


async def test_stream_sends_state_immediately_then_stops_on_disconnect():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    checks = iter([False, False, True])

    async def is_disconnected():
        return next(checks)

    events = [e async for e in price_events(cache, is_disconnected, interval=0)]
    assert events[0] == "retry: 2000\n\n"
    assert len(events) == 3  # retry + two data events, then disconnect
    assert all('"AAPL"' in e for e in events[1:])
