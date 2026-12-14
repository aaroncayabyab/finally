import io
from datetime import UTC, datetime, timedelta

import pytest
from rich.console import Console

from app.market import PriceCache
from app.market.demo import (
    DEFAULT_TICKERS,
    SPARK_CHARS,
    arrow,
    make_source,
    parse_args,
    render,
    run_demo,
    sparkline,
)
from app.market.demo import DemoState as State
from app.market.massive_source import MassiveDataSource
from app.market.simulator import SimulatorDataSource

T0 = datetime(2026, 12, 14, 15, 30, tzinfo=UTC)

# --- sparkline and arrows -------------------------------------------------------


def test_sparkline_scales_between_min_and_max():
    assert sparkline([1, 2, 3, 4, 5, 6, 7, 8]) == SPARK_CHARS
    assert sparkline([8, 1]) == "█▁"


def test_sparkline_edge_cases():
    assert sparkline([]) == ""
    assert sparkline([5, 5, 5]) == "▅▅▅"  # flat: a level line, no division by zero
    assert sparkline(range(100), width=10) == sparkline(range(90, 100))
    assert len(sparkline(range(100), width=10)) == 10


@pytest.mark.parametrize(
    ("direction", "symbol", "colour"),
    [("up", "▲", "green"), ("down", "▼", "red"), ("flat", "•", "dim"), ("??", "•", "dim")],
)
def test_arrows_are_coloured_by_direction(direction, symbol, colour):
    text = arrow(direction)
    assert text.plain == symbol
    assert colour in str(text.style)


# --- event detection ------------------------------------------------------------


class Feed:
    """Writes prices to a cache with increasing timestamps and feeds snapshots to a state."""

    def __init__(self):
        self.cache = PriceCache()
        self.state = State()
        self.ts = T0

    def tick(self, **prices: float):
        self.ts += timedelta(seconds=0.5)
        for ticker, price in prices.items():
            self.cache.update(ticker, price, 100.0, self.ts)
        return self.state.observe(self.cache.get_all(), self.ts)


def test_startup_tickers_are_not_events_but_later_additions_are():
    feed = Feed()
    assert feed.tick(AAPL=100.0) == []
    [event] = feed.tick(AAPL=100.1, PYPL=100.0)
    assert (event.ticker, event.kind) == ("PYPL", "added")


def test_removal_is_an_event_and_clears_history():
    feed = Feed()
    feed.tick(AAPL=100.0, MSFT=100.0)
    feed.cache.remove("MSFT")
    [event] = feed.tick(AAPL=100.1)
    assert (event.ticker, event.kind) == ("MSFT", "removed")
    assert "MSFT" not in feed.state.history


def test_jump_is_detected_with_its_size():
    feed = Feed()
    feed.tick(AAPL=100.0)
    assert feed.tick(AAPL=100.5) == []  # 0.5%: ordinary move
    events = feed.tick(AAPL=103.5)  # +3%
    jump = next(e for e in events if e.kind == "jump")
    assert "+3.0%" in jump.message and "$103.50" in jump.message


def test_day_levels_are_reported_once_each_with_no_flapping():
    feed = Feed()
    feed.tick(AAPL=100.0)
    kinds = [e.message for e in feed.tick(AAPL=101.2) if e.kind == "level"]
    assert kinds == ["crossed +1% on the day"]
    for price in (100.9, 101.1, 100.9, 101.3):  # hovering around +1%
        assert [e for e in feed.tick(AAPL=price) if e.kind == "level"] == []
    down = [e.message for e in feed.tick(AAPL=98.9) if e.kind == "level"]
    assert down == ["crossed -1% on the day"]


def test_unchanged_snapshot_adds_no_history():
    feed = Feed()
    feed.tick(AAPL=100.0)
    feed.state.observe(feed.cache.get_all(), feed.ts)  # same timestamp again
    assert list(feed.state.history["AAPL"]) == [100.0]


def test_session_range_tracks_low_and_high():
    feed = Feed()
    for price in (100.0, 100.4, 99.7, 100.1):
        feed.tick(AAPL=price)
    assert (feed.state.session_low["AAPL"], feed.state.session_high["AAPL"]) == (99.7, 100.4)


# --- rendering ------------------------------------------------------------------


def _render_text(state, prices) -> str:
    console = Console(file=io.StringIO(), width=140, force_terminal=True, color_system=None)
    console.print(render(state, prices, "simulator", 65.0))
    return console.file.getvalue()


def test_render_shows_tickers_events_and_header():
    feed = Feed()
    feed.tick(AAPL=100.0, MSFT=100.0)
    feed.tick(AAPL=103.0, MSFT=99.9)
    out = _render_text(feed.state, feed.cache.get_all())
    for expected in ("FinAlly", "source simulator", "01:05", "AAPL", "103.00", "▲", "▼"):
        assert expected in out
    assert "jumped +3.0%" in out and "Event log" in out


def test_render_before_first_prices():
    out = _render_text(State(), {})
    assert "waiting for first prices" in out and "No events yet" in out


# --- source choice, arguments and a real run ------------------------------------


async def test_make_source_follows_the_environment(monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    sim = make_source(PriceCache(), time_scale=10, event_probability=0.01)
    assert isinstance(sim, SimulatorDataSource)
    monkeypatch.setenv("MASSIVE_API_KEY", "k")
    massive = make_source(PriceCache(), time_scale=10, event_probability=0.01)
    assert isinstance(massive, MassiveDataSource)
    await massive.stop()


def test_parse_args_defaults_and_normalization():
    assert parse_args([]).tickers == list(DEFAULT_TICKERS)
    args = parse_args(["aapl", "brk.b", "AAPL", "-s", "3", "--width", "20"])
    assert args.tickers == ["AAPL", "BRK.B"]
    assert (args.seconds, args.width) == (3.0, 20)
    with pytest.raises(SystemExit):
        parse_args(["NOT-A-TICKER"])


async def test_run_demo_streams_live_prices(monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    console = Console(file=io.StringIO(), width=140, force_terminal=True, color_system=None)
    state = await run_demo(["AAPL", "NVDA"], seconds=1.3, event_probability=0, console=console)
    assert state.updates >= 2  # the initial prices plus at least one tick
    assert set(state.history) == {"AAPL", "NVDA"}
    assert len(state.history["AAPL"]) >= 2
    assert "NVDA" in console.file.getvalue()
