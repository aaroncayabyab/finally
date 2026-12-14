# Massive API Reference (Stock Prices)

Reference for the parts of the Massive REST API that FinAlly uses to fetch live and end-of-day stock prices for several tickers at once. Massive is the new name of Polygon.io. The design that uses this API is in [MARKET_INTERFACE.md](MARKET_INTERFACE.md).

Researched on 2026-12-14 from the Massive docs, pricing page and the official Python client (`massive-com/client-python`). Things the research could not confirm are marked **Unconfirmed**.

---

## 1. Summary for FinAlly

| Need | Endpoint | Calls | Plans |
|---|---|---|---|
| Live prices for all priced tickers | Full Market Snapshot, filtered with `tickers=` | 1 per poll | Starter and above (15 min delayed); Advanced and above (real time) |
| End-of-day prices for all tickers (free plan) | Grouped Daily (Daily Market Summary) | 1 per trading day | All, including Basic |
| Previous close for one ticker | Previous Day Bar | 1 per ticker | All |

- One snapshot call returns every ticker we ask for, so a poll costs one call however long the watchlist is.
- The free **Basic** plan cannot call snapshots. On Basic, prices come from Grouped Daily, which returns every US stock for one date in one call. Prices then change once a day, which is why the simulator is the default.

---

## 2. Plans and limits

| Plan | Snapshots | Data recency | History |
|---|---|---|---|
| Stocks Basic (free) | No | End of day | 2 years |
| Stocks Starter | Yes | 15 minutes delayed | 5 years |
| Stocks Developer | Yes | 15 minutes delayed | 10 years |
| Stocks Advanced ($199/month) | Yes | Real time | All |
| Stocks Business | Yes, plus `fmv` field | Real time | All |

- **Rate limits:** the free plan allows **5 calls per minute** (as stated in PLAN.md, from Massive's pricing). **Unconfirmed:** the pricing page did not show limits for paid plans when researched (Polygon's paid plans were unlimited); check the dashboard.
- **Prices of Starter and Developer:** Unconfirmed. See <https://massive.com/pricing>.
- Exceeding the limit returns HTTP `429`. Calling an endpoint your plan does not include returns HTTP `403` (Polygon's body was `"status": "NOT_AUTHORIZED"`; **unconfirmed** for Massive, so code should key on the status code, not the body).

Polling budget for FinAlly:

| Plan | Poll interval | Calls per minute |
|---|---|---|
| Basic | Grouped Daily, refreshed hourly | ≤ 1 |
| Starter / Developer | 15 s (data is delayed 15 min anyway) | 4 |
| Advanced | 2-5 s | 12-30 |

---

## 3. Authentication and base URL

- Base URL: `https://api.massive.com`. The old host `https://api.polygon.io` "remains supported for an extended period", but new code should use `api.massive.com`.
- API keys are at <https://massive.com/dashboard/keys>.
- Two ways to send the key, both documented:

```bash
# Header (preferred: keeps the key out of URLs and logs)
curl -H "Authorization: Bearer $MASSIVE_API_KEY" \
  "https://api.massive.com/v2/aggs/ticker/AAPL/prev"

# Query string
curl "https://api.massive.com/v2/aggs/ticker/AAPL/prev?apiKey=$MASSIVE_API_KEY"
```

FinAlly uses the header, so that the key never appears in logged URLs.

---

## 4. Endpoints

### 4.1 Full Market Snapshot (live prices, many tickers, one call)

```
GET /v2/snapshot/locale/us/markets/stocks/tickers
```

| Param | Type | Notes |
|---|---|---|
| `tickers` | string | Comma-separated, **case-sensitive** (`AAPL,TSLA,GOOG`). Omit or leave empty for all ~10,000 tickers |
| `include_otc` | boolean | Include OTC securities. Default `false` |

Response (abridged; values are illustrative, field names are from the docs):

```json
{
  "status": "OK",
  "count": 1,
  "tickers": [
    {
      "ticker": "AAPL",
      "todaysChange": 1.25,
      "todaysChangePerc": 0.66,
      "updated": 1765900800000000000,
      "day":     {"o": 190.10, "h": 192.90, "l": 189.70, "c": 192.40, "v": 41234567, "vw": 191.62},
      "min":     {"o": 192.38, "h": 192.52, "l": 192.31, "c": 192.50, "v": 120034, "vw": 192.44, "av": 41234567, "t": 1765900740000},
      "prevDay": {"o": 189.20, "h": 191.40, "l": 188.90, "c": 191.25, "v": 52345678, "vw": 190.31},
      "lastTrade": {"p": 192.50, "s": 100, "t": 1765900799123456789, "x": 4, "c": [14, 41]},
      "lastQuote": {"P": 192.51, "S": 3, "p": 192.49, "s": 2, "t": 1765900799100000000}
    }
  ]
}
```

Field reference:

| Field | Meaning |
|---|---|
| `lastTrade.p` | Last trade price. **Best "current price"** |
| `lastTrade.t` | Last trade time, Unix **nanoseconds** |
| `min.c` | Close of the most recent minute bar |
| `day.c` | Close (so far) of today's bar |
| `prevDay.c` | Previous trading day's close. **FinAlly's `reference_price`** |
| `todaysChange`, `todaysChangePerc` | Change from `prevDay.c` |
| `updated` | Last update of this snapshot, Unix **nanoseconds** |
| `lastQuote.p` / `lastQuote.P` | Bid / ask price |
| `fmv` | Fair market value, Business plans only |

Aggregate bars use short keys: `o` open, `h` high, `l` low, `c` close, `v` volume, `vw` volume-weighted average price, `av` accumulated volume, `t` timestamp (ms), `n` number of trades.

Gotchas:

- **Snapshots are cleared daily.** The docs say that from 2026-12-06 snapshot data is cleared before the overnight session opens at 9:00 PM ET (the Python client's docstring still says 12 AM ET). Right after the reset, `day`, `min` and `lastTrade` can be empty or zero. Fall back through `lastTrade.p` → `min.c` → `day.c` → `prevDay.c`, skipping `0` and missing values.
- A ticker that does not exist is simply missing from `tickers`; it is not an error.
- `tickers` is case-sensitive: send uppercase.
- Class shares use a dot: `BRK.B`.

### 4.2 Single Ticker Snapshot

```
GET /v2/snapshot/locale/us/markets/stocks/tickers/{stocksTicker}
```

Same fields as one item of the full snapshot, wrapped differently:

```json
{"status": "OK", "request_id": "…", "ticker": {"ticker": "AAPL", "lastTrade": {"p": 192.50}, "prevDay": {"c": 191.25}}}
```

FinAlly does not need it: the full snapshot with `tickers=` covers one ticker or many in one call.

### 4.3 Unified Snapshot (multi-asset, paginated)

```
GET /v3/snapshot?ticker.any_of=AAPL,MSFT&limit=250
```

| Param | Notes |
|---|---|
| `ticker` | One ticker. Prefixes for other assets: `O:` options, `C:` forex, `X:` crypto, `I:` indices |
| `ticker.any_of` | Comma-separated, at most 250 |
| `ticker.gte` / `.gt` / `.lte` / `.lt` | Range filters |
| `type` | `stocks`, `options`, `fx`, `crypto`, `indices` |
| `limit` | Default 10, max 250 |
| `order`, `sort` | Ordering |

Response: `{"status", "request_id", "next_url", "results": [...]}`. Each result has `ticker`, `type`, `name`, `market_status` (`open`, `closed`, `early_trading`, `late_trading`, `overnight_trading`), `session`, `last_trade`, `last_quote`, `last_minute`, and, for an unknown ticker, `"error": "NOT_FOUND"` with a `message`.

Useful when mixing asset classes, or to report unknown tickers explicitly. Same plan access as 4.1. FinAlly uses 4.1, which is simpler and not paginated.

### 4.4 Previous Day Bar (previous close, one ticker)

```
GET /v2/aggs/ticker/{stocksTicker}/prev?adjusted=true
```

```json
{
  "status": "OK", "ticker": "AAPL", "adjusted": true,
  "queryCount": 1, "resultsCount": 1, "request_id": "…",
  "results": [{"T": "AAPL", "o": 189.20, "h": 191.40, "l": 188.90, "c": 191.25, "v": 52345678, "vw": 190.31, "n": 612345, "t": 1765828800000}]
}
```

Available on **all plans**. One call per ticker, so on the free plan (5 calls/min) a 10-ticker watchlist takes two minutes. Prefer Grouped Daily.

### 4.5 Grouped Daily / Daily Market Summary (EOD, all tickers, one call)

```
GET /v2/aggs/grouped/locale/us/market/stocks/{date}?adjusted=true
```

| Param | Notes |
|---|---|
| `date` | `YYYY-MM-DD`, required. Data back to 2003-09-10 |
| `adjusted` | Split-adjusted. Default `true` |
| `include_otc` | Default `false` |

```json
{
  "status": "OK", "adjusted": true, "queryCount": 11000, "resultsCount": 11000, "request_id": "…",
  "results": [
    {"T": "AAPL", "o": 190.10, "h": 192.90, "l": 189.70, "c": 192.40, "v": 41234567, "vw": 191.62, "n": 598765, "t": 1765915200000},
    {"T": "MSFT", "o": 421.00, "h": 425.30, "l": 419.80, "c": 424.10, "v": 18234567, "vw": 422.75, "n": 301234, "t": 1765915200000}
  ]
}
```

- Available on **all plans**, including Basic. This is the free-plan way to price many tickers: one call returns every US stock.
- Weekends and market holidays return `resultsCount: 0` (no `results`). Today's date returns nothing until the day's data is published. To find the latest trading day, walk back from today until a date has results.
- `otc: true` appears only on OTC rows.

### 4.6 Daily Open/Close (one ticker, one date)

```
GET /v1/open-close/{stocksTicker}/{date}?adjusted=true
```

Returns `open`, `high`, `low`, `close`, `volume`, `preMarket`, `afterHours` for one day. **Unconfirmed:** the path comes from the Python client; its docs page was not read. Not used by FinAlly.

### 4.7 Aggregates (bars over a range)

```
GET /v2/aggs/ticker/{stocksTicker}/range/{multiplier}/{timespan}/{from}/{to}
```

Historical bars, e.g. `/range/1/day/2026-11-01/2026-12-01`. Paginated with `next_url`. Not used by FinAlly (there is no price history endpoint), but listed for completeness.

---

## 5. Python examples

### 5.1 Official client (`massive`)

```bash
uv add massive        # Python 3.10+; formerly the `polygon-api-client` package
```

```python
from massive import RESTClient

client = RESTClient()                    # reads MASSIVE_API_KEY from the environment
# client = RESTClient(api_key="...")     # or pass it explicitly

# Live prices for several tickers in one call (Starter plan and above)
snapshots = client.get_snapshot_all("stocks", ["AAPL", "MSFT", "NVDA"])
for s in snapshots:
    price = s.last_trade.price if s.last_trade else s.day.close
    print(s.ticker, price, s.prev_day.close, s.todays_change_percent)

# One ticker
snap = client.get_snapshot_ticker("stocks", "AAPL")

# Previous close (all plans)
for bar in client.get_previous_close_agg("AAPL"):
    print(bar.ticker, bar.close)

# Whole market for one date (all plans)
bars = client.get_grouped_daily_aggs("2026-12-11")
closes = {b.ticker: b.close for b in bars}
print(closes["AAPL"])

# Bars over a range (paginates automatically)
for agg in client.list_aggs("AAPL", 1, "day", "2026-11-01", "2026-12-01"):
    print(agg.timestamp, agg.close)
```

Exact signatures (from the client source):

```python
get_snapshot_all(market_type, tickers=None, params=None, raw=False, include_otc=False, options=None)
get_snapshot_ticker(market_type, ticker, params=None, raw=False, options=None)
get_previous_close_agg(ticker, adjusted=None, params=None, raw=False, options=None)
get_grouped_daily_aggs(date, adjusted=None, params=None, raw=False, locale="us",
                       market_type="stocks", include_otc=False, options=None)
get_daily_open_close_agg(ticker, date, adjusted=None, params=None, raw=False, options=None)
list_aggs(ticker, multiplier, timespan, from_, to, adjusted=None, sort=None, limit=None,
          params=None, raw=False, options=None)
list_universal_snapshots(type=None, ticker_any_of=None, order=None, limit=10, sort=None,
                         ticker_lt=None, ticker_lte=None, ticker_gt=None, ticker_gte=None,
                         ticker=None, params=None, raw=False, options=None)
```

`TickerSnapshot` attributes map from the JSON like this:

| JSON | Python attribute | Type |
|---|---|---|
| `ticker` | `ticker` | `str` |
| `day` | `day` | `Agg` (`open`, `high`, `low`, `close`, `volume`, `vwap`) |
| `min` | `min` | `MinuteSnapshot` (`close`, `accumulated_volume`, `timestamp`, …) |
| `prevDay` | `prev_day` | `Agg` |
| `lastTrade` | `last_trade` | `LastTrade` (`price`, …) |
| `lastQuote` | `last_quote` | `LastQuote` |
| `todaysChange` | `todays_change` | `float` |
| `todaysChangePerc` | `todays_change_percent` | `float` |
| `updated` | `updated` | `int`, nanoseconds |
| `fmv` | `fair_market_value` | `float` |

Notes:

- The client is **synchronous** (urllib3). In FastAPI call it through `asyncio.to_thread(...)`, never directly in the event loop.
- `RESTClient(maxsize=20)` sets the connection pool size for threaded use. Other options: `pagination`, `trace`, `verbose`, `proxy`, `ca_certs`.
- **Unconfirmed:** the attribute list of `LastTrade` was not read; `price` follows the client's naming pattern. `raw=True` returns the raw HTTP response if you prefer the JSON.

### 5.2 Plain HTTP with `httpx` (async; what FinAlly uses)

FinAlly calls the REST API directly with `httpx.AsyncClient`. It is async, so it does not block the event loop, and it gives direct access to status codes (`403` vs `429`), which the fallback logic needs. `httpx` is already a FastAPI test dependency.

```python
import os
import httpx

BASE_URL = "https://api.massive.com"


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=BASE_URL,
        headers={"Authorization": f"Bearer {os.environ['MASSIVE_API_KEY']}"},
        timeout=10.0,
    )


async def fetch_snapshot(client: httpx.AsyncClient, tickers: list[str]) -> dict[str, dict]:
    """Live snapshot for the given tickers. Raises httpx.HTTPStatusError on 403/429/5xx."""
    resp = await client.get(
        "/v2/snapshot/locale/us/markets/stocks/tickers",
        params={"tickers": ",".join(t.upper() for t in tickers)},
    )
    resp.raise_for_status()
    return {item["ticker"]: item for item in resp.json().get("tickers", [])}


def current_price(item: dict) -> float | None:
    """Best available price, skipping fields that are empty after the daily reset."""
    candidates = (
        (item.get("lastTrade") or {}).get("p"),
        (item.get("min") or {}).get("c"),
        (item.get("day") or {}).get("c"),
        (item.get("prevDay") or {}).get("c"),
    )
    return next((p for p in candidates if p), None)


async def fetch_grouped_daily(client: httpx.AsyncClient, date: str) -> dict[str, float]:
    """Closing price of every US stock on `date` (YYYY-MM-DD). Empty on non-trading days."""
    resp = await client.get(
        f"/v2/aggs/grouped/locale/us/market/stocks/{date}",
        params={"adjusted": "true"},
    )
    resp.raise_for_status()
    return {bar["T"]: bar["c"] for bar in resp.json().get("results", [])}
```

Usage:

```python
async with make_client() as client:
    snap = await fetch_snapshot(client, ["AAPL", "MSFT"])
    for ticker, item in snap.items():
        print(ticker, current_price(item), item["prevDay"]["c"])
```

### 5.3 Error handling

| Status | Meaning | What to do |
|---|---|---|
| `200` with ticker missing | Unknown ticker | Leave its price `null` |
| `401` | Bad or missing key | Log clearly; keep retrying on the normal interval |
| `403` `NOT_AUTHORIZED` | Plan lacks this endpoint (e.g. snapshot on Basic) | Switch to Grouped Daily |
| `429` | Rate limit exceeded | Back off (double the interval, up to a cap), keep last good prices |
| `5xx`, timeouts | Transient | Retry on the next poll; keep last good prices |

Never let a polling error crash the background task, and never log the API key.

---

## 6. Sources

- [Full Market Snapshot](https://massive.com/docs/rest/stocks/snapshots/full-market-snapshot)
- [Single Ticker Snapshot](https://massive.com/docs/rest/stocks/snapshots/single-ticker-snapshot.md)
- [Unified Snapshot](https://massive.com/docs/rest/stocks/snapshots/unified-snapshot)
- [Previous Day Bar](https://massive.com/docs/rest/stocks/aggregates/previous-day-bar.md)
- [Daily Market Summary (Grouped Daily)](https://massive.com/docs/rest/stocks/aggregates/daily-market-summary.md)
- [Quickstart (authentication)](https://massive.com/docs/rest/quickstart.md)
- [Pricing](https://massive.com/pricing)
- [Python client](https://github.com/massive-com/client-python) and its [REST examples](https://github.com/massive-com/client-python/tree/master/examples/rest)
