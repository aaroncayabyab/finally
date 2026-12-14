# backend/tests/market/test_simulator.py
import asyncio
import math
import statistics
from itertools import pairwise

import pytest

from app.market import PriceCache
from app.market.seeds import SEED_PRICES, TickerParams, params_for
from app.market.simulator import GBMSimulator, SimulatorDataSource

# --- seeds ----------------------------------------------------------------


def test_known_seed():
    assert params_for("AAPL").seed_price == 190.0
    assert params_for("AAPL").sector == "tech"


def test_unknown_ticker_params_are_deterministic_and_in_range():
    p = params_for("PYPL")
    assert p == params_for("PYPL")
    assert 10.0 <= p.seed_price <= 500.0
    assert 0.20 <= p.sigma <= 0.60
    assert p.sector == "other"
    assert params_for("ZZZZ").seed_price != p.seed_price


def test_default_watchlist_is_seeded():
    defaults = {"AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX"}
    assert defaults <= SEED_PRICES.keys()


# --- GBM maths --------------------------------------------------------------


def _log_returns(prices: list[float]) -> list[float]:
    return [math.log(b / a) for a, b in pairwise(prices)]


def test_prices_stay_positive_even_with_huge_volatility():
    sim = GBMSimulator(seed=1, time_scale=1e4, event_probability=0.01)
    sim.add("WILD", TickerParams(seed_price=1.0, sigma=2.0))
    for _ in range(20_000):
        assert sim.step()["WILD"] > 0


def test_log_return_statistics_match_gbm():
    sim = GBMSimulator(seed=7, event_probability=0.0)
    sim.add("T", TickerParams(seed_price=100.0, sigma=0.3, mu=0.0))
    prices = [sim.price("T")] + [sim.step()["T"] for _ in range(50_000)]
    returns = _log_returns(prices)
    dt = 0.5 / (252 * 6.5 * 3600)
    expected_sd = 0.3 * math.sqrt(dt)
    assert statistics.stdev(returns) == pytest.approx(expected_sd, rel=0.03)
    standard_error = expected_sd / math.sqrt(len(returns))
    assert abs(statistics.fmean(returns) - (-0.5 * 0.3**2 * dt)) < 4 * standard_error


def test_same_seed_same_prices_different_seed_different_prices():
    def run(seed):
        sim = GBMSimulator(seed=seed)
        sim.add("AAPL")
        sim.add("PYPL")
        return [sim.step() for _ in range(100)]

    assert run(1) == run(1)
    assert run(1) != run(2)


def test_sector_correlation():
    sim = GBMSimulator(seed=3, event_probability=0.0)
    for t in ("AAPL", "MSFT", "JPM", "PYPL"):
        sim.add(t)
    history = {t: [sim.price(t)] for t in sim.tickers}
    for _ in range(20_000):
        for t, p in sim.step().items():
            history[t].append(p)
    r = {t: _log_returns(p) for t, p in history.items()}
    assert statistics.correlation(r["AAPL"], r["MSFT"]) == pytest.approx(0.61, abs=0.05)
    assert statistics.correlation(r["AAPL"], r["JPM"]) == pytest.approx(0.25, abs=0.05)
    assert statistics.correlation(r["AAPL"], r["PYPL"]) == pytest.approx(0.25, abs=0.05)


def test_events_move_price_two_to_five_percent():
    sim = GBMSimulator(seed=5, event_probability=1.0)
    sim.add("T", TickerParams(seed_price=100.0, sigma=1e-9, mu=0.0))
    prev = 100.0
    for _ in range(200):
        price = sim.step()["T"]
        assert 0.0199 <= abs(price / prev - 1) <= 0.0501
        prev = price


def test_no_large_moves_without_events():
    sim = GBMSimulator(seed=5, event_probability=0.0)
    sim.add("NVDA")
    prev = sim.price("NVDA")
    for _ in range(10_000):
        price = sim.step()["NVDA"]
        assert abs(price / prev - 1) < 0.01
        prev = price


# --- ticker set -----------------------------------------------------------


def test_add_remove_and_readd_resumes():
    sim = GBMSimulator(seed=1)
    assert sim.add("AAPL") == 190.0
    assert sim.reference_price("AAPL") == 190.0
    for _ in range(10):
        sim.step()
    last = sim.price("AAPL")
    sim.remove("AAPL")
    assert "AAPL" not in sim.step()
    assert sim.add("AAPL") == last
    assert sim.reference_price("AAPL") == 190.0


# --- adapter ----------------------------------------------------------------


async def test_start_prices_before_first_tick_and_add_is_immediate():
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=10, seed=1)
    await source.start(["AAPL"])
    assert cache.get_price("AAPL") == 190.0
    await source.add_ticker("ZZZZ")
    assert cache.get_price("ZZZZ") == params_for("ZZZZ").seed_price
    await source.stop()


async def test_ticks_update_cache_and_removed_ticker_stays_gone():
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=0.01, seed=1)
    await source.start(["AAPL", "MSFT"])
    await asyncio.sleep(0.1)
    assert cache.get("AAPL").price != 190.0
    assert cache.get("AAPL").reference_price == 190.0

    await source.remove_ticker("MSFT")
    await asyncio.sleep(0.05)
    assert cache.get("MSFT") is None
    assert source.get_tickers() == {"AAPL"}
    await source.stop()
    await source.stop()  # idempotent


async def test_tick_errors_do_not_kill_the_loop(monkeypatch):
    cache = PriceCache()
    source = SimulatorDataSource(cache, update_interval=0.01, seed=1)
    await source.start(["AAPL"])
    calls = {"n": 0}
    real_step = source._sim.step

    def flaky_step():
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real_step()

    monkeypatch.setattr(source._sim, "step", flaky_step)
    await asyncio.sleep(0.1)
    assert calls["n"] > 2
    assert source.is_running
    await source.stop()


def test_app_source_runs_at_demo_time_scale():
    from app.market.simulator import DEMO_TIME_SCALE, TRADING_SECONDS_PER_YEAR

    source = SimulatorDataSource(PriceCache())
    assert DEMO_TIME_SCALE == 10.0
    assert source._sim._dt == pytest.approx(0.5 * DEMO_TIME_SCALE / TRADING_SECONDS_PER_YEAR)
