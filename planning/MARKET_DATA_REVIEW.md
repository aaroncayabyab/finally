# Market Data Backend: Code Review

Reviewed on 2026-12-14 at commit `1d49886` (PR #5, "Add market data backend").

**Scope:** everything under `backend/` (`app/market/*`, `tests/market/*`, `pyproject.toml`), checked against `PLAN.md` §5, §6, §8, §11 and §12, `MARKET_DATA_DESIGN.md` (the design this code implements), and the background documents `MARKET_INTERFACE.md`, `MARKET_SIMULATOR.md` and `MASSIVE_API.md`.

## Resolution (2026-12-14)

All findings were addressed on branch `fix/market-data-review`. Details are in [MARKET_DATA_DESIGN.md](MARKET_DATA_DESIGN.md) §18.

| Finding | Status |
|---|---|
| 3.1 `uv.lock` missing | ✅ Committed. `backend/.python-version` was **not** added: with pyenv shims on `PATH` and no pyenv-installed 3.12, it made every `python3` call in `backend/` hang. Python 3.12 (as in Docker) is covered by `requires-python` and verified by test runs |
| 3.2 No app wiring | ✅ `app/main.py`, `app/services/pricing.py`, and a minimal `app/database/` (full PLAN §7 schema, seed, read helpers), plus route-level SSE tests using an in-process ASGI driver (`tests/asgi.py`) |
| 3.3 Massive restart | ✅ HTTP client created lazily; restart covered by a contract test for both sources |
| 3.4 End-of-day call budget | ✅ First Grouped Daily call is spaced after the 403; days already fetched survive a 429 |
| 3.5 SSE alignment | ✅ Version-driven: one event per cache change, keep-alive comment when idle |
| 3.6 Timestamps | ✅ Always rendered in UTC |
| 3.7 `direction` vs displayed price | ✅ Documented on `PriceUpdate.direction`; the frontend must flash on a change in the displayed price |
| 3.8 Demo realism | ✅ Simulator runs at 10× market time in the app; event size stays 2-5 % as PLAN §6 requires |
| 3.9 Tidy-ups | ✅ Build system, `is_running`, ruff config and clean lint. `GBMSimulator._last_seen` left as is (negligible) |
| §4 Test gaps | ✅ All added. **85 tests pass** (was 56), coverage 96 %, 20 of 20 repeat runs green, Python 3.12 and 3.13 |

The market data backend is ready for the next milestone (portfolio, trade and watchlist APIs), which should call `sync_priced_tickers` after each committed watchlist removal, closing sell and reset.

## Verdict

**Approve, with small follow-ups.** The implementation is clean, small and well tested, and it meets every market data requirement in PLAN §6. No correctness bug affects the simulator path, which is the default. The issues below are in edge cases of the Massive path, in packaging (the lockfile is missing), and in integration pieces that cannot exist until the database milestone.

---

## 1. What was run

| Check | Result |
|---|---|
| `uv run pytest` (Python 3.13) | **56 passed** in ~2 s |
| `uv run --python 3.12 pytest` (the Docker version, PLAN §11) | **56 passed** |
| 15 consecutive full runs | 15 of 15 passed; no flaky timing tests seen |
| Coverage (`pytest-cov`) | **95 %** overall. Every module is at 100 % except `massive_source.py` (98 %), `stream.py` (90 %; the FastAPI route itself) and `__main__.py` (0 %; a demo) |
| `uv run python -m app.market 2` (demo) | Works. Prices start at their seeds with direction `flat`, then move by about 1 to 2 cents per tick |
| Live SSE under real uvicorn (scratch app wiring `stream.router` and a simulator) | `200`, `text/event-stream`, `cache-control: no-cache`, `x-accel-buffering: no`. `retry: 2000` comes first, then one `data:` event about every 500 ms in the PLAN §6 wire format |
| `ruff check` | Only 8 × `UP017` (use `datetime.UTC` instead of `timezone.utc`). This is a style rule, not a defect |
| Ad hoc probes (scratch scripts, not committed) | See findings 2.2, 2.3, 3.1 and 3.3 |

## 2. Conformance

### 2.1 Against the design document

All 17 files are a faithful copy of the code in `MARKET_DATA_DESIGN.md` §3 to §15. A `diff -w` against the code blocks extracted from the document shows only the extra `# backend/...` path comment at the top of each file. Two files from the design's module layout are missing:

- `backend/app/main.py`, the lifespan wiring of §13.1
- `backend/app/services/pricing.py`, `sync_priced_tickers` of §13.2

Both import `app.database`, which does not exist yet, so leaving them out is reasonable. See finding 3.2.

### 2.2 Against PLAN.md §6

| Requirement | Status |
|---|---|
| One abstract interface, two implementations chosen by `MASSIVE_API_KEY`; blank key means simulator | ✅ `factory.py`, tested with unset, empty, whitespace and set keys |
| Tickers uppercase, 1-5 letters, optional `.X` class suffix | ✅ `normalize_ticker`, tested |
| Cache holds price, previous price, reference price and timestamp | ✅ `PriceUpdate` |
| Change % = `(price - ref) / ref * 100` | ✅ guarded against a zero reference |
| GBM, per-ticker μ/σ, ~500 ms, correlated moves, 2-5 % events | ✅ GBM statistics, sector correlation (0.61 / 0.25) and event size are verified statistically |
| Any valid ticker gets a deterministic seed and is priced immediately | ✅ SHA-256 based, so it survives restarts |
| Simulator `reference_price` = price at session start | ✅ also kept when a ticker is removed and added back |
| Massive: REST polling, 15 s, `reference_price` = previous close, new ticker `null` until next poll | ✅ plus an automatic fallback to end-of-day data on the free plan (403) |
| SSE: all tickers per event, full state on connect, `direction` up/down/flat | ✅ verified live |
| Price the union of watchlist and positions | ⏳ owned by `sync_priced_tickers` and the lifespan wiring, not yet written (finding 3.2) |
| Single worker, in-process background task | ✅ by design; to be enforced in the Dockerfile `CMD` |

### 2.3 Strengths

- **Clear layering.** `GBMSimulator` is pure and synchronous. Massive parsing consists of pure functions. The SSE generator is a plain function of the cache. Each is tested without timing or network.
- **Robust background loops.** `_poll_once()` never raises and returns the next delay, so the error policy is a table you can test (500, timeouts, bad JSON, 401, 403, and 429 backoff that grows, is capped and resets).
- **Careful with the free plan.** The end-of-day walk skips weekends without a call and stops at the trading day it already has.
- **Safe with secrets.** The key goes in the `Authorization` header, is never logged, and the tests assert that `apiKey` never appears in a URL.
- **No stale prices after removal.** Both sources drop the cache entry on `remove_ticker`. Massive also ignores removed tickers in a response that was already in flight.

---

## 3. Findings

Severity: **P1** should be fixed before the next milestone builds on it; **P2** worth fixing; **P3** minor or a suggestion.

### 3.1 [P1] `uv.lock` is not committed

`backend/uv.lock` is absent from the repository. Running the tests generated it locally, and it now shows as untracked. PLAN §11 has the Dockerfile run `uv sync` from the lockfile. Without it, builds are not reproducible, and `uv sync --locked` / `--frozen` in Docker fails.

**Fix:** commit `backend/uv.lock`. Consider also adding `backend/.python-version` set to `3.12`, so local runs match the Docker image. uv picked Python 3.13 here.

### 3.2 [P1, for the next milestone] Nothing serves the SSE route or keeps the priced set in sync yet

`stream.router` reads `request.app.state.price_cache`, but no app includes the router or sets that state, and `sync_priced_tickers` does not exist. These depend on the database, so this is a sequencing gap, not a defect. The next agent must:

- create `app/main.py` exactly as in design §13.1 (`init_db()` before `source.start(...)`, `source.stop()` on shutdown)
- create `app/services/pricing.py` and call it after watchlist removals, sells that close a position, and reset, **after** the transaction commits (design §13.2)
- add one route-level test. Note that `httpx.ASGITransport` buffers the whole body, so it hangs on this endless stream. Use a `price_events` interval with a fake `is_disconnected`, Starlette's `TestClient` streaming, or a real uvicorn as in this review.

### 3.3 [P2] `MassiveDataSource` cannot be restarted after `stop()`

`stop()` closes the `httpx.AsyncClient`, but `start()` does not create a new one. A probe running `start → stop → start` produced no error at start. Instead, the poll loop then logged `RuntimeError: Cannot send a request, as the client has been closed` with a full traceback on every poll, indefinitely. The simulator restarts fine.

The contract says start once and stop once, so the app is unaffected today. But a later "switch source" or test fixture could fall into this silently.

**Fix:** create the client lazily in `start()` (and set it to `None` in `stop()`), or raise a clear error if `start()` is called after `stop()`.

### 3.4 [P2] End-of-day startup can exceed 5 calls per minute in rare cases, and a 429 in the middle of a walk discards its progress

On the free plan, the first snapshot call returns `403` and the first Grouped Daily call follows at once (delay `0`). Later calls are 12 s apart. When the walk needs 5 or more weekday calls (holiday weeks, or startup shortly after a long closure), the calls land at t = 0, 0, 12, 24, 36, 48 s. That is 6 calls in under a minute, assuming the `403` counts toward the limit.

If a `429` arrives mid-walk, every day already fetched is thrown away. The probe confirmed this: Dec 25 returned empty, Dec 24 returned 429, nothing was cached, and the next try was 120 s later, starting from scratch.

**Fix (either one):** wait `eod_call_gap` before the first Grouped Daily call after switching modes, or keep the partial `found` list between attempts. Low impact: the common startup costs 3 to 4 calls in total.

### 3.5 [P3] SSE ticks are not aligned with simulator ticks

The SSE generator and the simulator each sleep 0.5 s independently, so their phases drift apart. Over 30 s, 1 of 61 events repeated the previous tick. Equally, a tick can occasionally be skipped, and then an event's `previous_price` is a price the client never received. This is harmless because the frontend flashes on "differs from the last price received" (PLAN §10), but sparklines get the occasional duplicate or gap.

**Optional fix:** poll `cache.version` every ~50 ms and send only when it changes, with a 0.5 s keep-alive resend. This also stops resending unchanged Massive prices twice a second.

### 3.6 [P3] `format_timestamp` assumes a UTC-aware datetime

A naive datetime is rendered as `2026-01-01T12:00:00.000`, with no `Z`. A non-UTC aware datetime keeps its offset. Both sources always pass UTC today, but `PriceCache.update` accepts any datetime.

**Fix:** `ts.astimezone(timezone.utc)` in `format_timestamp`, or assert `tzinfo` in `PriceCache.update`.

### 3.7 [P3] `direction` and the displayed prices can disagree

The live stream showed `"price":189.98,"previous_price":189.98,"direction":"down"`. This is the documented behaviour (design §4: `direction` comes from the unrounded prices). The frontend agent must flash on a change in the displayed price, as PLAN §10 says, and must not use `direction` alone. Flag this in the frontend handoff.

### 3.8 [P3] Demo realism (tuning, not a bug)

With real-time Δt (`time_scale = 1`), a stock moves about 0.18 % in 5 minutes, which is the whole sparkline window. A 2-5 % event is therefore 10-30× the normal range, and it turns a sparkline into a step function for the next 5 minutes. With 10 tickers, one event happens somewhere about every 100 s. This is fine for realism, but for a demo that should feel live, consider `time_scale` ≈ 10-30, or events of 0.5-2 %. Both are one-line changes (design §16).

### 3.9 [P3] Minor tidy-ups

- `pyproject.toml` has `[tool.hatch.build.targets.wheel]` but no `[build-system]`, so uv treats the project as virtual and the hatch section is dead config. Imports work only through `pythonpath = ["."]` in pytest, or by running from `backend/`. Either add a hatchling `[build-system]` or remove the hatch section. Remember that the Dockerfile `CMD` must run from `/app`.
- Contract tests reach into the private `source._task`, and Massive unit tests call `_poll_once()`. This is acceptable and explained in design §15, but a public `is_running` property would be cleaner.
- `GBMSimulator._last_seen` grows by one float for every distinct ticker ever removed. This is negligible.
- `UP017` lint (`datetime.UTC`) if the project adopts ruff with pyupgrade rules.

---

## 4. Test gaps worth adding

| Area | Missing case |
|---|---|
| Massive end-of-day mode | `403` in eod mode → `max_backoff`; `429` in eod mode → backoff from `error_retry`; a weekday holiday in the walk; giving up after `MAX_LOOKBACK_DAYS`; `eod_call_gap` actually spacing calls |
| Massive in-flight removal | A ticker removed while a snapshot request is in flight is not written back (the `if ticker in self._tickers` branch) |
| Massive lifecycle | Behaviour of `start` after `stop` (finding 3.3) |
| SSE route | One HTTP-level test of status, media type and headers, once `main.py` exists (finding 3.2) |
| Models | Naive or non-UTC timestamp formatting (finding 3.6) |

---

## 5. Recommended actions, in order

1. Commit `backend/uv.lock` (and optionally `.python-version` = 3.12). **P1**
2. When the database lands: add `main.py` and `services/pricing.py` exactly as in design §13, plus one SSE route test. **P1**
3. Make `MassiveDataSource` restartable, or make a restart fail loudly. **P2**
4. Space the first Grouped Daily call, or keep partial walk results across a `429`. **P2**
5. Add the test gaps in §4.
6. Optional: SSE aligned to `cache.version`, UTC normalization in `format_timestamp`, demo tuning of `time_scale` or event size.
