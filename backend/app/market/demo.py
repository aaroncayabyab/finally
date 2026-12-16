"""Live terminal dashboard for the market data backend: `uv run market-demo`.

Shows every priced ticker with a colour-coded direction arrow, its change on the
day, a live sparkline and its session range, plus a log of notable events (2-5%
jumps, crossing whole-percent levels on the day, tickers added or removed).

Uses the same source selection as the app: the simulator by default, Massive when
MASSIVE_API_KEY is set. Requires the dev dependencies (rich), which `uv run`
installs by default.
"""

import argparse
import asyncio
import math
import os
import time
from collections import deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime

try:
    from rich import box
    from rich.console import Console, Group
    from rich.live import Live
    from rich.panel import Panel
    from rich.table import Table
    from rich.text import Text
except ImportError as exc:  # a runtime-only install (no dev group)
    raise SystemExit("market-demo needs the dev dependencies (rich): run `uv sync`") from exc

from .cache import PriceCache
from .factory import create_market_data_source
from .interface import MarketDataSource
from .models import PriceUpdate
from .simulator import DEMO_TIME_SCALE, SimulatorDataSource
from .tickers import normalize_ticker

DEFAULT_TICKERS = ("AAPL", "GOOGL", "MSFT", "AMZN", "TSLA", "NVDA", "META", "JPM", "V", "NFLX")
SPARK_CHARS = "▁▂▃▄▅▆▇█"
SPARK_WIDTH = 40
HISTORY = 600  # points kept per ticker, like the frontend's ring buffer (PLAN.md §10)
JUMP_THRESHOLD = 0.015  # a one-tick move this large is reported as an event
EVENT_LOG_SIZE = 10
POLL_SECONDS = 0.1
DEMO_EVENT_PROBABILITY = 0.002  # 4x the app's default, so events show up within a minute

ARROWS: dict[str, tuple[str, str]] = {
    "up": ("▲", "bold green"),
    "down": ("▼", "bold red"),
    "flat": ("•", "dim"),
}


def sparkline(values: Sequence[float], width: int = SPARK_WIDTH) -> str:
    """The last `width` values as block characters, scaled between their min and max."""
    points = list(values)[-width:]
    if not points:
        return ""
    low, high = min(points), max(points)
    if math.isclose(low, high):
        return SPARK_CHARS[len(SPARK_CHARS) // 2] * len(points)
    top = len(SPARK_CHARS) - 1
    return "".join(SPARK_CHARS[round((p - low) / (high - low) * top)] for p in points)


def arrow(direction: str) -> Text:
    symbol, style = ARROWS.get(direction, ARROWS["flat"])
    return Text(symbol, style=style)


def signed_style(value: float) -> str:
    return "green" if value > 0 else "red" if value < 0 else "dim"


@dataclass
class Event:
    at: datetime
    ticker: str
    kind: str  # "jump", "level", "added" or "removed"
    message: str
    style: str


@dataclass
class DemoState:
    """Everything the dashboard shows, updated from cache snapshots."""

    history: dict[str, deque[float]] = field(default_factory=dict)
    session_low: dict[str, float] = field(default_factory=dict)
    session_high: dict[str, float] = field(default_factory=dict)
    levels: dict[str, set[int]] = field(default_factory=dict)  # day levels reached
    last_seen: dict[str, datetime] = field(default_factory=dict)
    events: deque[Event] = field(default_factory=lambda: deque(maxlen=EVENT_LOG_SIZE))
    updates: int = 0
    total_events: int = 0

    def observe(self, prices: Mapping[str, PriceUpdate], now: datetime) -> list[Event]:
        """Record one cache snapshot. Returns the events it produced, newest last."""
        self.updates += 1
        new: list[Event] = []

        for ticker in sorted(self.history.keys() - prices.keys()):
            for table in (self.history, self.session_low, self.session_high, self.levels):
                table.pop(ticker, None)
            self.last_seen.pop(ticker, None)
            new.append(Event(now, ticker, "removed", "removed from the priced set", "dim"))

        for ticker, entry in sorted(prices.items()):
            if ticker not in self.history:
                self.history[ticker] = deque([entry.price], maxlen=HISTORY)
                self.session_low[ticker] = self.session_high[ticker] = entry.price
                self.levels[ticker] = _levels_up_to(_level(entry.change_percent))
                self.last_seen[ticker] = entry.timestamp
                if self.updates > 1:  # tickers present at startup are not news
                    new.append(Event(now, ticker, "added", f"added at ${entry.price:,.2f}", "cyan"))
                continue
            if entry.timestamp == self.last_seen[ticker]:
                continue  # no new price for this ticker in this snapshot
            self.last_seen[ticker] = entry.timestamp
            self.history[ticker].append(entry.price)
            self.session_low[ticker] = min(self.session_low[ticker], entry.price)
            self.session_high[ticker] = max(self.session_high[ticker], entry.price)
            new.extend(self._detect(entry, now))

        self.events.extend(new)
        self.total_events += len(new)
        return new

    def _detect(self, entry: PriceUpdate, now: datetime) -> list[Event]:
        found = []
        if entry.previous_price:
            move = entry.price / entry.previous_price - 1
            if abs(move) >= JUMP_THRESHOLD:
                found.append(
                    Event(
                        now,
                        entry.ticker,
                        "jump",
                        f"⚡ jumped {move:+.1%} to ${entry.price:,.2f}",
                        "bold yellow",
                    )
                )
        level = _level(entry.change_percent)
        reached = self.levels[entry.ticker]
        if level not in reached:  # each level is reported once per session, so no flapping
            reached |= _levels_up_to(level)
            found.append(
                Event(
                    now,
                    entry.ticker,
                    "level",
                    f"crossed {level:+d}% on the day",
                    signed_style(level),
                )
            )
        return found


def _level(change_percent: float) -> int:
    """Whole-percent level, rounded toward zero: +2.7% -> 2, -0.4% -> 0."""
    return int(change_percent)


def _levels_up_to(level: int) -> set[int]:
    """Every level from 0 to `level`: a jump from 0% to +3% also passes +1% and +2%."""
    step = 1 if level >= 0 else -1
    return set(range(0, level + step, step))


def render(
    state: DemoState,
    prices: Mapping[str, PriceUpdate],
    source_name: str,
    elapsed: float,
    spark_width: int = SPARK_WIDTH,
) -> Group:
    """The whole dashboard: header, ticker table and event log."""
    header = Text.assemble(
        ("FinAlly", "bold #ecad0a"),
        ("  market data  ", "bold #209dd7"),
        (f"source {source_name}", "white"),
        ("  ·  ", "dim"),
        (f"{len(prices)} tickers", "white"),
        ("  ·  ", "dim"),
        (f"{state.updates} updates", "white"),
        ("  ·  ", "dim"),
        (f"{state.total_events} events", "white"),
        ("  ·  ", "dim"),
        (f"{int(elapsed // 60):02d}:{int(elapsed % 60):02d}", "white"),
    )

    table = Table(box=box.SIMPLE_HEAVY, expand=False, header_style="bold #209dd7")
    table.add_column("Ticker", style="bold")
    table.add_column("Price", justify="right")
    table.add_column("", justify="center")
    table.add_column("Day", justify="right")
    table.add_column(f"Sparkline (last {spark_width} ticks)", no_wrap=True)
    table.add_column("Session range", justify="right", style="dim")

    for ticker, entry in sorted(prices.items()):
        history = state.history.get(ticker, [entry.price])
        trend = history[-1] - history[max(0, len(history) - spark_width)]
        price_style = {"up": "bold green", "down": "bold red"}.get(entry.direction, "white")
        table.add_row(
            ticker,
            Text(f"{entry.price:,.2f}", style=price_style),
            arrow(entry.direction),
            Text(f"{entry.change_percent:+.2f}%", style=signed_style(entry.change_percent)),
            Text(sparkline(history, spark_width), style=signed_style(trend)),
            f"{state.session_low.get(ticker, entry.price):,.2f} – "
            f"{state.session_high.get(ticker, entry.price):,.2f}",
        )
    if not prices:
        table.add_row("—", Text("waiting for first prices…", style="dim"), "", "", "", "")

    log = Table.grid(padding=(0, 1))
    for event in reversed(state.events):
        log.add_row(
            Text(event.at.strftime("%H:%M:%S"), style="dim"),
            Text(f"{event.ticker:<6}", style="bold"),
            Text(event.message, style=event.style),
        )
    if not state.events:
        log.add_row(Text("No events yet: watching for jumps and day-level crossings", "dim"))

    return Group(
        Panel(header, border_style="#753991"),
        table,
        Panel(log, title="Event log", title_align="left", border_style="#753991"),
        Text("Ctrl+C to quit", style="dim"),
    )


def make_source(cache: PriceCache, time_scale: float, event_probability: float) -> MarketDataSource:
    """Massive when MASSIVE_API_KEY is set (like the app); otherwise a livelier simulator."""
    if os.environ.get("MASSIVE_API_KEY", "").strip():
        return create_market_data_source(cache)
    return SimulatorDataSource(cache, time_scale=time_scale, event_probability=event_probability)


async def run_demo(
    tickers: Sequence[str],
    seconds: float | None = None,
    time_scale: float = DEMO_TIME_SCALE,
    event_probability: float = DEMO_EVENT_PROBABILITY,
    spark_width: int = SPARK_WIDTH,
    console: Console | None = None,
) -> DemoState:
    """Run the dashboard until `seconds` have passed (forever if None). Returns the final state."""
    console = console or Console()
    cache = PriceCache()
    source = make_source(cache, time_scale, event_probability)
    state = DemoState()
    started = time.monotonic()
    await source.start(tickers)
    try:
        version = None
        with Live(console=console, refresh_per_second=8, transient=False) as live:
            while seconds is None or time.monotonic() - started < seconds:
                current, prices = cache.snapshot()
                if current != version:
                    version = current
                    state.observe(prices, datetime.now())
                    live.update(
                        render(state, prices, source.name, time.monotonic() - started, spark_width)
                    )
                await asyncio.sleep(POLL_SECONDS)
    finally:
        await source.stop()
    return state


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="market-demo", description="Live terminal dashboard of FinAlly market data."
    )
    parser.add_argument(
        "tickers",
        nargs="*",
        default=list(DEFAULT_TICKERS),
        help="tickers to price (default: the default watchlist)",
    )
    parser.add_argument(
        "-s", "--seconds", type=float, default=None, help="stop after this many seconds"
    )
    parser.add_argument(
        "--time-scale",
        type=float,
        default=DEMO_TIME_SCALE,
        help=f"simulator market time per real second (default {DEMO_TIME_SCALE:g})",
    )
    parser.add_argument(
        "--event-probability",
        type=float,
        default=DEMO_EVENT_PROBABILITY,
        help=f"simulator chance of a 2-5%% jump per ticker per tick "
        f"(default {DEMO_EVENT_PROBABILITY:g})",
    )
    parser.add_argument(
        "--width", type=int, default=SPARK_WIDTH, help="sparkline width in characters"
    )
    args = parser.parse_args(argv)
    try:
        args.tickers = list(dict.fromkeys(normalize_ticker(t) for t in args.tickers))
    except ValueError as exc:
        parser.error(str(exc))
    return args


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    try:
        asyncio.run(
            run_demo(
                args.tickers,
                seconds=args.seconds,
                time_scale=args.time_scale,
                event_probability=args.event_probability,
                spark_width=args.width,
            )
        )
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
