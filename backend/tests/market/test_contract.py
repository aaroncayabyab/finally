# backend/tests/market/test_contract.py
import asyncio

import httpx
import pytest

from app.market import MarketDataSource, PriceCache
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource


def massive_handler(request: httpx.Request) -> httpx.Response:
    tickers = request.url.params["tickers"].split(",")
    items = [{"ticker": t, "lastTrade": {"p": 100.0}, "prevDay": {"c": 99.0}} for t in tickers]
    return httpx.Response(200, json={"status": "OK", "tickers": items})


@pytest.fixture(params=["simulator", "massive"])
async def source(request):
    cache = PriceCache()
    if request.param == "simulator":
        src: MarketDataSource = SimulatorDataSource(cache, update_interval=0.01, seed=42)
    else:
        src = MassiveDataSource(
            cache, api_key="k", poll_interval=0.01, transport=httpx.MockTransport(massive_handler)
        )
    yield src
    await src.stop()


async def test_prices_appear_change_set_and_disappear(source):
    await source.start({"AAPL", "MSFT"})
    await asyncio.sleep(0.05)
    assert source.cache.get_price("AAPL") is not None

    await source.add_ticker("PYPL")
    await source.add_ticker("PYPL")  # no-op
    await asyncio.sleep(0.05)
    assert source.cache.get_price("PYPL") is not None

    await source.remove_ticker("AAPL")
    await source.remove_ticker("AAPL")  # no-op
    assert source.cache.get("AAPL") is None
    await asyncio.sleep(0.05)
    assert source.cache.get("AAPL") is None  # later ticks/polls do not bring it back

    await source.set_tickers({"MSFT", "JPM"})
    await asyncio.sleep(0.05)
    assert source.get_tickers() == {"MSFT", "JPM"}
    assert set(source.cache.get_all()) == {"MSFT", "JPM"}


async def test_get_tickers_returns_a_copy(source):
    await source.start({"AAPL"})
    source.get_tickers().add("HACK")
    assert source.get_tickers() == {"AAPL"}


async def test_stop_is_idempotent_and_leaves_no_task(source):
    await source.start({"AAPL"})
    assert source.is_running
    await source.stop()
    await source.stop()
    assert not source.is_running


async def test_can_restart_after_stop(source, caplog):
    await source.start({"AAPL"})
    await asyncio.sleep(0.02)
    await source.stop()
    source.cache.clear()

    await source.start({"AAPL"})
    await asyncio.sleep(0.05)
    assert source.is_running
    assert source.cache.get_price("AAPL") is not None
    assert not [r for r in caplog.records if r.levelname in ("ERROR", "WARNING")]
