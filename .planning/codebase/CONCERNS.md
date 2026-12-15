---
last_mapped_commit: a72f11347a2da270c7febfc2245abb4658b9b8e0
last_mapped_at: 2026-12-14
---
# Codebase Concerns

**Analysis Date:** 2026-12-14

## Scope and Baseline

Only the market data component (`backend/app/market/`) is implemented. Routes for portfolio, trades, watchlist, chat, reset and the snapshot cleanup task do not exist yet. There is no `frontend/`, no `Dockerfile`, and no static file serving. Items below marked **Gap** are differences between the implemented code and `planning/PLAN.md`, not defects in what exists.

Baseline: `cd backend && .venv/bin/python -m pytest -q` reports 102 passed, and `.venv/bin/ruff check app tests` reports no findings.

## Tech Debt

**Watchlist seed order is alphabetical, not the PLAN order:**
- Issue: All ten default watchlist rows get the same `added_at` value in `init_db()`, so `get_watchlist_tickers()` (`ORDER BY added_at, ticker`) falls back to alphabetical order. The watchlist will show AAPL, AMZN, GOOGL, JPM, META, MSFT, NFLX, NVDA, TSLA, V instead of the PLAN order (AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX).
- Files: `backend/app/database/__init__.py` (`init_db`, `get_watchlist_tickers`), `planning/PLAN.md` section 7.
- Impact: Cosmetic, but visible on first launch.
- Fix approach: Give each seed row a distinct `added_at` (for example, `now` plus its index in `DEFAULT_WATCHLIST`), or order by an explicit sequence column.

**Schema evolution has no migration path:**
- Issue: `schema.sql` uses `CREATE TABLE IF NOT EXISTS`, and `init_db()` seeds only when `users_profile` has no `default` row. Any later column or constraint change will not reach an existing `finally.db` in the `finally-data` volume.
- Files: `backend/app/database/schema.sql`, `backend/app/database/__init__.py`.
- Impact: Once real users have data, a schema change silently does nothing, or fails at query time.
- Fix approach: Add a `schema_version` table or `PRAGMA user_version` check and ordered migration scripts before the first schema change. PLAN section 7 asks for no separate migration step, so keep the mechanism inside `init_db()`.

**Database location is decided by directory existence:**
- Issue: `_default_db_path()` uses `backend/db/` if that directory exists, and otherwise `<repo>/db/`. Creating `backend/db/` by accident silently moves the database.
- Files: `backend/app/database/__init__.py` (`_default_db_path`, `DB_PATH`).
- Impact: A developer can end up with two databases and lose track of which one holds their data.
- Fix approach: Read an explicit environment variable (for example, `FINALLY_DB_PATH`) with the current logic as the default. Log the resolved path at startup.

**Two timestamp formatters:**
- Issue: `utc_now_iso()` in `backend/app/database/__init__.py` writes whole seconds (`2026-12-11T15:30:00Z`). `format_timestamp()` in `backend/app/market/models.py` writes milliseconds. Both are documented as ISO UTC, but they differ.
- Impact: Low now. Trade and snapshot timestamps and SSE timestamps will not compare cleanly if ordering by string.
- Fix approach: Keep one helper in `app/database` or a shared `app/clock` module, and state the precision in PLAN section 8.

**Demo tool shipped in the production package:**
- Issue: `backend/app/market/demo.py` is inside the `app` wheel (`packages = ["app"]` in `backend/pyproject.toml`) and imports `rich` at module level. `rich` is only in the `dev` dependency group, while `[project.scripts] market-demo` points at the same module.
- Files: `backend/app/market/demo.py`, `backend/pyproject.toml`.
- Impact: In the production image (`uv sync --frozen --no-dev`), the `market-demo` script fails on import. Nothing in the app imports `demo.py`, so the server itself is unaffected.
- Fix approach: Move `demo.py` out of `app/` (for example, `backend/tools/`) or document that the script is dev-only.

**Simulator state grows with ticker churn:**
- Issue: `GBMSimulator.remove()` keeps `_last_seen` and `_reference` for every removed ticker, so memory grows with the number of distinct tickers ever added during a process lifetime.
- Files: `backend/app/market/simulator.py` (`GBMSimulator.add`, `remove`).
- Impact: Negligible for a single-user app. It matters only if tickers are added and removed in bulk through chat.
- Fix approach: Accept as-is, or prune on reset.

**Massive mode is sticky for the process lifetime:**
- Issue: Once a 403 switches `MassiveDataSource` to `eod` mode, it never switches back to snapshot mode, even after the plan is upgraded.
- Files: `backend/app/market/massive_source.py` (`_delay_after_status`, `_mode`).
- Impact: Requires a restart after a plan change.
- Fix approach: Retry snapshot mode once per EOD refresh cycle (about hourly), or document the restart requirement.

## Known Bugs

**Invalid or unauthorized Massive key can be read as "no snapshot access":**
- Symptoms: With a wrong key, a 403 from the snapshot endpoint switches the source to EOD mode and logs "Massive plan has no snapshot access; switching to end-of-day prices". Later EOD calls with the same key then fail with the "check MASSIVE_API_KEY and plan" error after a 300 s backoff.
- Files: `backend/app/market/massive_source.py` (`_delay_after_status`).
- Trigger: `MASSIVE_API_KEY` is set to an invalid value and the provider answers 403 rather than 401.
- Workaround: Check the log for the second message. The first message is misleading in this case.
- Confidence: Moderate. The provider's status code for invalid keys is not verified here.

**Newly added Massive tickers are missing from the SSE stream until the next poll:**
- Symptoms: After `add_ticker()` in snapshot mode, the ticker is in the priced set but not in the cache, so `/api/stream/prices` omits it until the next successful poll (up to 15 s on the free-tier setting). PLAN section 6 requires `price: null` for that ticker in the watchlist response.
- Files: `backend/app/market/massive_source.py` (`add_ticker`), `backend/app/market/stream.py` (`format_prices_event` reads only the cache).
- Trigger: Adding a ticker through the watchlist endpoint once that endpoint exists.
- Workaround: None needed for the simulator, which prices immediately.
- Note: The watchlist layer must merge priced tickers with `null` prices. The SSE layer should not be expected to report unpriced tickers.

**Unknown Massive tickers stay unpriced without any signal:**
- Symptoms: A ticker the provider does not know gets no cache entry, with no error and no log line, so it looks like a slow poll.
- Files: `backend/app/market/massive_source.py` (`_write_eod`, `_poll_snapshot`).
- Trigger: Any ticker that passes local validation but is not listed by the provider.
- Workaround: None yet. PLAN requires trades on unpriced tickers to fail with 400.

## Security Considerations

**No API authentication, by design, with a public-bind risk:**
- Risk: Anyone who can reach port 8000 can trade and spend OpenAI credit once chat exists.
- Files: `backend/app/main.py`, and the planned `Dockerfile` and start scripts (not yet present).
- Current mitigation: None in code. PLAN section 11 requires publishing on `127.0.0.1` only.
- Recommendations: When the Dockerfile and scripts are written, enforce `-p 127.0.0.1:8000:8000` in the scripts and in `docker-compose.yml`. Add a startup warning if the app binds to `0.0.0.0` outside Docker.

**Secrets handling is correct so far, with one watch point:**
- Risk: `MASSIVE_API_KEY` could leak into logs or URLs.
- Files: `backend/app/market/massive_source.py` (`_http`, which sends the key as a Bearer header; the key is not in URLs). `backend/app/market/factory.py` (reads the key from the environment and logs only the source name).
- Current mitigation: The key is sent in a header, not in query parameters. No code logs the key value.
- Recommendations: Keep it that way. When LLM code lands, do not log the `OPENAI_API_KEY` value or the full request payload. `.env` exists at the repo root and is gitignored (`.gitignore` line 138). Keep it out of the image: the Dockerfile must not `COPY` it.

**Prompt injection and auto-execution (planned):**
- Risk: PLAN auto-executes LLM trades with no confirmation. A crafted message or a hostile watchlist entry could drive trades.
- Files: Not yet implemented.
- Recommendations: Validate every LLM trade with the same server-side rules as manual trades (quantity, side, cash and shares). Cap the number of actions per message. Never trust a ticker from the model without `normalize_ticker()`.

## Performance Bottlenecks

**SSE poll copies the full price dict on every 50 ms check:**
- Problem: Each connected client calls `cache.snapshot()` every 50 ms (`POLL_SECONDS`). `snapshot()` copies the dict before the version is compared, so copying happens 20 times a second per client even when nothing changed.
- Files: `backend/app/market/stream.py` (`price_events`), `backend/app/market/cache.py` (`snapshot`).
- Cause: `snapshot()` always copies; `version` is read separately.
- Improvement path: Read `cache.version` first, and take the snapshot only when it has changed. Keep `snapshot()` for the rare case that needs the pair together.

**Event loop work scales with tickers on every tick:**
- Problem: `GBMSimulator.step()` runs synchronously inside `SimulatorDataSource._run`, and `format_prices_event` sorts and serializes every ticker for every client on every change.
- Files: `backend/app/market/simulator.py` (`step`), `backend/app/market/stream.py` (`format_prices_event`).
- Cause: Both are O(tickers) per tick, and serialization happens once per client instead of once per tick.
- Improvement path: Serialize once per version and share the string across clients. Fine up to a few hundred tickers; revisit if the watchlist limit is raised.

**Massive snapshot request lists every ticker in one URL:**
- Problem: `_poll_snapshot` joins all priced tickers into one `tickers=` query parameter with no cap.
- Files: `backend/app/market/massive_source.py` (`_poll_snapshot`).
- Cause: No batching.
- Improvement path: Batch at a documented size (for example, 100 tickers) when the watchlist can grow.

**Synchronous SQLite inside async code (planned):**
- Problem: `init_db()` and `priced_tickers()` are synchronous and run inside the async lifespan. Once trade and chat handlers call the same helpers from `async def` routes, each call blocks the event loop.
- Files: `backend/app/main.py`, `backend/app/services/pricing.py`, `backend/app/database/__init__.py`.
- Cause: `connect()` is blocking, and `sqlite3` has no async driver here.
- Improvement path: Declare DB-touching route handlers as plain `def` so FastAPI runs them in the threadpool, or wrap calls with `asyncio.to_thread`. Use one connection per call, as `connect()` already does.

## Fragile Areas

**`sync_priced_tickers` must be called after every commit that changes the priced set:**
- Files: `backend/app/services/pricing.py`, `backend/app/main.py`.
- Why fragile: Nothing enforces the call. A watchlist removal, a closing sell, or a reset that skips `sync_priced_tickers` leaves stale prices or drops prices for held tickers. The function is only wired at startup today.
- Safe modification: Call it from one helper that every mutation route uses, after the transaction commits. Do not call it inside the transaction.
- Test coverage: `backend/tests/test_app.py` covers the function directly. No test covers the route-level calls because the routes do not exist yet.

**Massive poller state machine:**
- Files: `backend/app/market/massive_source.py` (`_poll_once`, `_delay_after_status`, `_refresh_eod`, `_fetched_days`).
- Why fragile: Mode switching, 429 backoff, and the partially fetched EOD walk share state (`_backoff`, `_mode`, `_eod`, `_fetched_days`). The unit tests drive `_poll_once()` directly, which exercises the logic but not the real loop timing.
- Safe modification: Change one branch at a time and re-run `tests/market/test_massive.py`. Keep the 12 s spacing between Grouped Daily calls, because it is what keeps the free plan under 5 calls per minute.
- Test coverage: 18 tests cover parsing, polling, error policy and the EOD walk. The live loop is not covered.

**Simulator re-add resumes the last price:**
- Files: `backend/app/market/simulator.py` (`add`, `_last_seen`).
- Why fragile: A ticker removed and later re-added continues from its last simulated price, while a freshly seeded ticker starts from its seed. This is intentional but differs from the PLAN statement that prices restart from seeds, which only applies across restarts.
- Safe modification: Keep the behavior, and document it in `planning/MARKET_DATA_SUMMARY.md` if it changes.

**Simulator time scale departs from real time:**
- Files: `backend/app/market/simulator.py` (`DEMO_TIME_SCALE = 10.0`).
- Why fragile: Volatility is effectively 10 times real-time. Sparklines look livelier than market data, and anyone comparing with real quotes will see a difference.
- Safe modification: The constant has a justification comment. Change it only with the sparkline and event tests (`tests/market/test_simulator.py`).

**Direction and rounding in the wire format:**
- Files: `backend/app/market/models.py` (`direction`, `to_dict`).
- Why fragile: `direction` compares unrounded prices, but `to_dict` rounds to cents. A move under half a cent yields `"up"` or `"down"` with identical displayed prices. The docstring says the frontend must flash on the displayed price, but nothing enforces that.
- Safe modification: Keep the docstring rule, and add the same rule to the frontend contract when the frontend is written.

## Scaling Limits

**Single process, single worker:**
- Current capacity: One price cache, one simulator, one SQLite file, and one worker. Any number of SSE clients share the cache, but each runs its own poll loop.
- Limit: PLAN requires `--workers 1` because the cache and the market task live in process memory. A second worker would run a second simulator, and its prices would disagree with the first.
- Scaling path: Not needed for the course scope. Multi-user support would require moving prices and portfolio state behind one service, as PLAN section 6 notes.

**Massive free tier:**
- Current capacity: 5 calls per minute. Snapshot access is refused on the free plan, so the source falls back to one Grouped Daily walk per hour, with 12 s spacing.
- Limit: Prices do not move during the day on the free plan. This is a provider limit, not a code limit, and PLAN section 6 says to use the simulator for live motion.
- Scaling path: Poll interval is configurable on the constructor (`poll_interval`), but it is not read from the environment. Set it per plan when a paid key is used.

## Dependencies at Risk

**`httpx` used directly instead of the official Massive client:**
- Risk: A hand-written HTTP client must track provider URL paths and response fields (`/v2/snapshot/...`, `/v2/aggs/grouped/...`). The response parsing (`parse_snapshot`, `parse_grouped_daily`) is the only protection against shape changes.
- Impact: A provider change breaks prices silently, because the poller logs a warning and keeps stale prices.
- Migration plan: Keep the current approach (recorded in `planning/MARKET_DATA_SUMMARY.md` section 14). Add a contract test against a recorded response when the provider changes.

**LiteLLM is planned but not declared:**
- Risk: PLAN section 9 requires LiteLLM `v1.101.0` or later for `gpt-6-luna`, and `reasoning_effort="low"`. `backend/pyproject.toml` has no LiteLLM or OpenAI dependency.
- Impact: Chat cannot be built until it is added, and the lock file will change.
- Migration plan: Add `litellm>=1.101.0` when chat starts, then update `backend/uv.lock`.

## Missing Critical Features

**Gap: most of the API:**
- Problem: `/api/portfolio`, `/api/portfolio/trade`, `/api/portfolio/history`, `/api/portfolio/reset`, `/api/watchlist` (GET, POST, DELETE), `/api/chat` (GET, POST) do not exist. Only `/api/health` and `/api/stream/prices` are registered (`backend/app/main.py`, `backend/app/market/stream.py`).
- Blocks: Trading, the portfolio view, the watchlist UI, and chat.

**Gap: error response format:**
- Problem: PLAN section 8 requires every error to be `{"detail": "message"}`, with FastAPI's list-valued validation errors overridden to a string. No exception handler exists in `backend/app/main.py`.
- Blocks: A consistent frontend error display, and the 422 contract.

**Gap: ticker validation at the API boundary:**
- Problem: `normalize_ticker()` exists (`backend/app/market/tickers.py`) and maps to `InvalidTickerError`, but no route calls it, and no code maps `InvalidTickerError` to HTTP 422.
- Blocks: Watchlist and trade endpoints.

**Gap: static frontend serving and Docker packaging:**
- Problem: No `frontend/` project, no static mount, no `Dockerfile`, no `scripts/start_*`, no `docker-compose.yml`. PLAN section 11 requires a `static/` directory and `/app/db`.
- Blocks: Running the app as PLAN describes (`http://localhost:8000`).

**Gap: snapshot recording and cleanup:**
- Problem: `portfolio_snapshots` is defined but never written. No 60-second recorder, no post-trade snapshot, and no hourly thinning task exist.
- Blocks: The P&L chart and `/api/portfolio/history`.

**Gap: reset and the trade rules:**
- Problem: No reset transaction, no cash check, no weighted average cost, no position deletion at zero, and no 4-decimal limit on quantity.
- Blocks: Trading and the reset button.

## Test Coverage Gaps

**Route-level behavior is untested because the routes do not exist:**
- What's not tested: Status codes and response shapes for the endpoints in PLAN section 8, and the error handler.
- Files: `backend/tests/test_app.py` covers health and the SSE route only.
- Risk: The first route work can break the SSE route or the lifespan without notice.
- Priority: High once routes begin.

**No test covers the real Massive poll loop or its timing:**
- What's not tested: `_run()` scheduling, cancellation during a sleep inside the EOD walk, and the interaction between `stop()` and an in-flight request.
- Files: `backend/app/market/massive_source.py`, `backend/tests/market/test_massive.py`.
- Risk: A hang on shutdown would only appear in a live run.
- Priority: Medium.

**No test checks the 403 classification with a bad key:**
- What's not tested: Whether an invalid key reaches the EOD path as described in Known Bugs.
- Files: `backend/tests/market/test_massive.py`.
- Risk: The misleading log and the 300 s backoff stay unnoticed.
- Priority: Low.

**No test for the watchlist seed order:**
- What's not tested: The order returned by `get_watchlist_tickers()` on a fresh database.
- Files: `backend/tests/test_database.py`.
- Risk: The alphabetical order from Tech Debt stays unnoticed.
- Priority: Low.

---

*Concerns audit: 2026-12-14*
