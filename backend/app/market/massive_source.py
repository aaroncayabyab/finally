# backend/app/market/massive_source.py
"""Massive (formerly Polygon.io) REST poller. Used when MASSIVE_API_KEY is set."""

import asyncio
import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

import httpx

from .cache import PriceCache
from .interface import MarketDataSource

log = logging.getLogger(__name__)

BASE_URL = "https://api.massive.com"
SNAPSHOT_PATH = "/v2/snapshot/locale/us/markets/stocks/tickers"
GROUPED_PATH = "/v2/aggs/grouped/locale/us/market/stocks/{day}"
MAX_LOOKBACK_DAYS = 10
EOD_CLOSE_UTC = time(21, 0)  # 4 PM New York in winter; an approximate close time is enough
MAX_ERROR_DETAIL = 200  # characters of the provider's error text kept in a log line

Mode = Literal["snapshot", "eod"]


@dataclass(frozen=True, slots=True)
class _EodData:
    day: date  # latest trading day loaded
    closes: dict[str, float]  # that day's close per ticker
    prev_closes: dict[str, float]  # the trading day before

    @property
    def timestamp(self) -> datetime:
        return datetime.combine(self.day, EOD_CLOSE_UTC, tzinfo=UTC)


def _ns_to_datetime(ns: int | None) -> datetime:
    """Massive snapshot times are Unix nanoseconds; 0 or missing means 'now'."""
    if not ns:
        return datetime.now(UTC)
    return datetime.fromtimestamp(ns / 1e9, tz=UTC)


def pick_price(item: dict) -> float | None:
    """Best current price from a snapshot item, skipping fields emptied by the daily reset."""
    for value in (
        (item.get("lastTrade") or {}).get("p"),
        (item.get("min") or {}).get("c"),
        (item.get("day") or {}).get("c"),
        (item.get("prevDay") or {}).get("c"),
    ):
        if value:
            return float(value)
    return None


def parse_snapshot(payload: dict) -> list[tuple[str, float, float, datetime]]:
    """(ticker, price, reference_price, timestamp) for each priceable snapshot item."""
    rows = []
    for item in payload.get("tickers") or []:
        ticker = item.get("ticker")
        price = pick_price(item)
        if not ticker or price is None:
            continue
        reference = (item.get("prevDay") or {}).get("c") or price
        ts = _ns_to_datetime((item.get("lastTrade") or {}).get("t") or item.get("updated"))
        rows.append((ticker, price, float(reference), ts))
    return rows


def parse_grouped_daily(payload: dict) -> dict[str, float]:
    """Close per ticker from a Grouped Daily response. Empty on weekends and holidays."""
    return {
        bar["T"]: float(bar["c"])
        for bar in payload.get("results") or []
        if bar.get("T") and bar.get("c")
    }


def _provider_error(response: httpx.Response) -> str:
    """The provider's reason for an error response, for logs: the body's `error`, else
    `message`, else `status`, cut to MAX_ERROR_DETAIL characters.

    Reads only the body, which never echoes the API key (it travels in a header).
    """
    try:
        body = response.json()
    except ValueError:  # not JSON (includes undecodable bytes)
        body = None
    if isinstance(body, dict):
        for field in ("error", "message", "status"):
            if value := body.get(field):
                return str(value)[:MAX_ERROR_DETAIL]
    return "no detail"


class MassiveDataSource(MarketDataSource):
    name = "massive"

    def __init__(
        self,
        cache: PriceCache,
        api_key: str,
        poll_interval: float = 15.0,
        eod_refresh: float = 3600.0,
        eod_call_gap: float = 12.0,
        error_retry: float = 60.0,
        max_backoff: float = 300.0,
        transport: httpx.AsyncBaseTransport | None = None,  # tests pass httpx.MockTransport
        today: Callable[[], date] | None = None,  # tests pass a fixed date
    ) -> None:
        super().__init__(cache)
        self._tickers: set[str] = set()
        self._poll_interval = poll_interval
        self._eod_refresh = eod_refresh
        self._eod_call_gap = eod_call_gap
        self._error_retry = error_retry
        self._max_backoff = max_backoff
        self._today = today or (lambda: datetime.now(UTC).date())
        self._mode: Mode = "snapshot"
        self._eod: _EodData | None = None
        self._backoff = 0.0
        # Trading days already fetched during an end-of-day walk, kept until the walk
        # completes so a 429 part-way through does not waste the calls already made
        self._fetched_days: dict[date, dict[str, float]] = {}
        self._api_key = api_key
        self._transport = transport
        self._client: httpx.AsyncClient | None = None  # created on first use, closed by stop()

    def _http(self) -> httpx.AsyncClient:
        """The HTTP client, created on first use so the source can be restarted after stop()."""
        if self._client is None:
            self._client = httpx.AsyncClient(
                base_url=BASE_URL,
                headers={"Authorization": f"Bearer {self._api_key}"},  # keeps the key out of URLs
                timeout=10.0,
                transport=self._transport,
            )
        return self._client

    @property
    def mode(self) -> Mode:
        return self._mode

    # --- interface --------------------------------------------------------

    async def start(self, tickers: Iterable[str]) -> None:
        self._tickers = set(tickers)
        if self._task is None:
            self._task = asyncio.create_task(self._run(), name="massive-poller")

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def add_ticker(self, ticker: str) -> None:
        if ticker in self._tickers:
            return
        self._tickers.add(ticker)
        if self._eod is not None:  # eod data covers every US stock: price it now
            self._write_eod(ticker)

    async def remove_ticker(self, ticker: str) -> None:
        self._tickers.discard(ticker)
        self.cache.remove(ticker)

    def get_tickers(self) -> set[str]:
        return set(self._tickers)

    # --- polling loop -----------------------------------------------------

    async def _run(self) -> None:
        delay = 0.0  # first poll is immediate
        while True:
            if delay:
                await asyncio.sleep(delay)
            delay = await self._poll_once()

    async def _poll_once(self) -> float:
        """One poll. Returns seconds until the next one. Never raises except on cancellation."""
        try:
            if self._mode == "snapshot":
                await self._poll_snapshot()
            else:
                await self._refresh_eod()
        except httpx.HTTPStatusError as exc:
            return self._delay_after_status(exc.response)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("Massive poll failed (%s): %s", type(exc).__name__, exc)
            return self._base_retry()
        except Exception:
            log.exception("Unexpected error in Massive poll")
            return self._base_retry()
        self._backoff = 0.0
        return self._poll_interval if self._mode == "snapshot" else self._eod_refresh

    def _base_retry(self) -> float:
        return self._poll_interval if self._mode == "snapshot" else self._error_retry

    def _delay_after_status(self, response: httpx.Response) -> float:
        """Log an HTTP error by its cause and return the delay before the next poll.

        401 is a bad key, 403 a plan without the data asked for, 429 a rate limit, and
        anything else a transient failure that keeps the last prices.
        """
        status = response.status_code
        detail = _provider_error(response)
        if status == 401:
            log.error("Massive rejected MASSIVE_API_KEY (HTTP 401: %s); check the key", detail)
            return self._max_backoff
        if status == 403 and self._mode == "snapshot":
            log.warning(
                "Massive plan has no snapshot access (HTTP 403: %s); "
                "switching to end-of-day prices",
                detail,
            )
            self._mode = "eod"
            # Space the first Grouped Daily call like the rest: the 403 itself may
            # count toward the free plan's 5 calls/min
            return self._eod_call_gap
        if status == 403:
            log.error(
                "Massive plan does not include end-of-day data (HTTP 403: %s); check the plan",
                detail,
            )
            return self._max_backoff
        if status == 429:
            self._backoff = min(
                self._backoff * 2 if self._backoff else self._base_retry() * 2,
                self._max_backoff,
            )
            log.warning("Massive rate limit hit; next poll in %.0f s", self._backoff)
            return self._backoff
        log.warning("Massive returned HTTP %s; keeping last prices", status)
        return self._base_retry()

    # --- snapshot mode ----------------------------------------------------

    async def _poll_snapshot(self) -> None:
        if not self._tickers:
            return
        resp = await self._http().get(
            SNAPSHOT_PATH, params={"tickers": ",".join(sorted(self._tickers))}
        )
        resp.raise_for_status()
        for ticker, price, reference, ts in parse_snapshot(resp.json()):
            if ticker in self._tickers:  # skip tickers removed while the request was in flight
                self.cache.update(ticker, price, reference, ts)

    # --- end-of-day mode --------------------------------------------------

    async def _refresh_eod(self) -> None:
        """Load the two most recent trading days, reusing the day already loaded."""
        found: list[tuple[date, dict[str, float]]] = []
        day = self._today()
        calls = 0
        for _ in range(MAX_LOOKBACK_DAYS):
            if self._eod is not None and day == self._eod.day:
                if not found:
                    self._fetched_days.clear()
                    return  # no newer trading day yet: nothing changed
                found.append((day, self._eod.closes))
                break
            if day in self._fetched_days:  # fetched by an earlier, interrupted walk
                found.append((day, self._fetched_days[day]))
                if len(found) == 2:
                    break
            elif day.weekday() < 5:  # Saturday and Sunday never have data: no call
                if calls:
                    # stay under 5 calls/min on the free plan
                    await asyncio.sleep(self._eod_call_gap)
                calls += 1
                closes = await self._grouped_daily(day)
                if closes:
                    self._fetched_days[day] = closes  # a published close never changes
                    found.append((day, closes))
                    if len(found) == 2:
                        break
            day -= timedelta(days=1)

        self._fetched_days.clear()
        if not found:
            log.warning(
                "Massive returned no end-of-day data for the last %d days", MAX_LOOKBACK_DAYS
            )
            return
        latest_day, latest = found[0]
        previous = found[1][1] if len(found) > 1 else latest
        self._eod = _EodData(latest_day, latest, previous)
        log.info("Massive end-of-day prices loaded for %s", latest_day.isoformat())
        for ticker in self._tickers:
            self._write_eod(ticker)

    async def _grouped_daily(self, day: date) -> dict[str, float]:
        resp = await self._http().get(
            GROUPED_PATH.format(day=day.isoformat()), params={"adjusted": "true"}
        )
        resp.raise_for_status()
        return parse_grouped_daily(resp.json())

    def _write_eod(self, ticker: str) -> None:
        eod = self._eod
        if eod is None or ticker not in eod.closes:
            return  # unknown ticker: stays null
        close = eod.closes[ticker]
        self.cache.update(ticker, close, eod.prev_closes.get(ticker, close), eod.timestamp)
