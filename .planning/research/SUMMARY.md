# Project Research Summary

**Project:** FinAlly (Finance Ally), AI-powered trading workstation
**Domain:** AI-copilot simulated trading terminal (live-streaming UI, SQLite portfolio, LLM that auto-executes trades)
**Researched:** 2026-12-14
**Confidence:** MEDIUM-HIGH (versions and backend wiring HIGH; UX conventions and LLM/Recharts integration details MEDIUM, some LOW)

## Executive Summary

The market-data core (simulator, Massive client, PriceCache, SSE stream, SQLite init) already exists. What remains is a conventional but exacting build: a thin FastAPI HTTP layer over a single `Portfolio` application service, a Next.js static-export SPA fed by one external price store, an LLM chat that calls the same service as the REST routes, and Docker plus Playwright packaging. Experts build this with one write path for money (one `BEGIN IMMEDIATE` transaction plus an asyncio lock), a streaming store kept outside React state, and a mock LLM that goes through the real parse-and-execute path. PLAN.md fixes the feature set. The research adds how each feature must behave to feel production-grade (tabular numbers, null handling, reliable flash, time-scale charts, action receipts).

Recommended approach: fix the known foundation issues first (DB path, error format, transaction helper, seed order, SSE copy cost), then build the Portfolio service and API, then the frontend in two lanes (market layer can start in parallel with the API), then chat (mock first, real model second), snapshot cleanup, and finally packaging with E2E. Use Next 16.5.1 / React 19 / Tailwind 4 / Recharts 3.11 / Zustand 5 on the frontend, `litellm.acompletion` on the backend, and Vitest 5 plus Playwright for tests. Stay on TypeScript 5.9 (TS 7 breaks `npm ci` via eslint peers).

Key risks: (1) a trade race or double-spend if the read-check-write is not inside `BEGIN IMMEDIATE` (verified locally that legacy `connect()` does not protect it); (2) event-loop blocking by sync SQLite or sync LiteLLM freezing every SSE client; (3) forgetting `sync_priced_tickers` on one of five mutation paths; (4) float and rounding bugs (dust positions, fill price differing from displayed price); (5) a React re-render storm from the 2 Hz stream. Each has a concrete prevention below and maps to a phase. Auto-executing AI trades also need guard rails (action caps, ticker normalization, single-flight chat).

## Key Findings

### Recommended Stack

Full detail in `.planning/research/STACK.md`. Versions were read from registries on 2026-12-14. The existing backend lock (FastAPI 0.168.1, Starlette 1.10.0, uvicorn 0.57.0, pydantic 2.14.4) is unchanged.

**Core technologies:**
- Next.js 16.5.1 (App Router, `output: 'export'`) with React 19.3.1: fixed by PLAN, one origin, single page.
- TypeScript ^5.9 (not 7.x): `eslint-config-next` and `typescript-eslint` require `<6.1.0`.
- Tailwind CSS 4.3.5 (CSS-first `@theme`, no `tailwind.config.js`) via `@tailwindcss/turbopack`; fallback is `@tailwindcss/postcss`.
- Recharts 3.11.3: main chart, P&L chart, treemap; use the `responsive` prop, `isAnimationActive={false}` on live series. Sparklines are plain SVG.
- Zustand 5.1.0 for the price store (external to React); hand-written `useSyncExternalStore` is an acceptable alternative.
- `geist` fonts (bundled; never `next/font/google` in Docker), `lucide-react`, `clsx`, `tailwind-merge`, built-in `Intl.*` formatters.
- LiteLLM (`>=1.101.0,<2`, locks 1.113.4) with async `acompletion`, `reasoning_effort="low"`, `timeout=30`, `num_retries=0`, no `temperature`. Set `LITELLM_LOCAL_MODEL_COST_MAP=True` in the image.
- Vitest 5.1.2 + jsdom 31 + RTL 16 + jest-dom 8 + `vite@8`; Playwright 1.66.0 in its own `test/` package (Chromium only).
- Node 26 LTS (`node:26-slim`), `python:3.12-slim`, uv 0.13.15 copied from the pinned official image.
- Backend: no new deps beyond `litellm` and an explicit `pydantic`. No ORM, `sse-starlette`, `aiofiles`, `python-dotenv`.

### Expected Features

Full detail in `.planning/research/FEATURES.md`. PLAN.md is the MVP: all panels are required. The split is polish that must ship versus polish that can wait.

**Must have (table stakes, beyond PLAN's contract):**
- Shared formatters, `tabular-nums`, signed/colored changes, `—` for null prices (never `$0.00`/`NaN`), reduced-motion handling, skeletons, inline errors, stable `data-testid`/`data-state` hooks for E2E.
- Connection dot with three states and a manual reconnect with backoff after EventSource goes CLOSED.
- Watchlist flash that reliably re-triggers, SVG sparklines, add/remove with client validation and inline errors, default selected ticker.
- Main chart with animation off and a warming-up state; heatmap with clamped diverging colors, empty state, stable layout; P&L chart with true time axis, live tail, baseline, gap breaks, 60 s refetch.
- Trade bar with in-flight lockout, success toast, inline server errors, no Enter-submit.
- Chat with history, loading plus "still thinking", inline action receipts (executed/failed with reason), refetch on executed actions, retry on 502/504, persistent 503 notice, safe text rendering.
- Reset modal (focus on Cancel) with full state refresh.

**Should have (differentiators, in order of demo impact):**
- "AI did this" highlight on affected rows and tiles (the biggest wow).
- Suggested prompts in empty chat; trade cost estimate with soft warning; reference lines and gradient fills; animated header total; clickable receipts, weight % column, Close prefill.

**Defer (v2+ / anti-features):**
- Confirmation dialogs, token streaming, timeframe selectors/candles, limit orders, optimistic trade updates, global hotkeys, confetti/gamification, light theme, symbol search, drag-reorder watchlist, mobile-first layout, proactive AI messages. Most need a PLAN or schema change.

### Architecture Approach

Full detail in `.planning/research/ARCHITECTURE.md`. Dependency direction on the backend is `main` -> `api` -> `services` -> (`database`, `market`, `llm`). Routers are thin; the `Portfolio` service is the only write path for cash, positions, trades, watchlist, reset and snapshots; the chat service calls it rather than writing SQL. Pure sync functions (`trading.py`, `valuation.py`, `snapshots.py`) hold the math and are unit-tested without an event loop. The LLM sits behind an `LLMClient` protocol (LiteLLM, Mock, Unavailable) chosen at startup. Background tasks (60 s snapshot recorder, hourly cleanup) are lifespan-owned. On the frontend, the EventSource lives in a ref-counted singleton feeding a Zustand store and mutable ring buffers (dedup by timestamp); components use narrow selectors; heavy charts are throttled to about 1 Hz; `useLivePortfolio` combines server state with live prices so header, positions, heatmap and P&L tail agree.

**Major components:**
1. `Portfolio` service (lock + `transaction(immediate=True)` + post-commit `sync_priced_tickers`): all mutations, AI and manual.
2. `api/` layer plus `api/errors.py`: single `{"detail": str}` format, domain-exception mapping, JSON 404 for unknown `/api/*`.
3. `llm/` and `services/chat.py`: schema, prompt, clients; orchestration (context, LLM call unlocked, watchlist then trades, persist; nothing stored on failure).
4. `tasks/periodic.py`: snapshot recorder and cleanup with per-iteration error handling.
5. Frontend `priceStream` + `marketStore` + ring buffers, plus server-state hooks and the `features/` panels.
6. Static mount of the export, registered last and only when the directory exists.

### Critical Pitfalls

Full list (16) in `.planning/research/PITFALLS.md`. Top five:

1. **Trade race / double-spend** — legacy `connect()` does not open a transaction before `SELECT`. Use a `transaction(immediate=True)` helper with `busy_timeout`, wrapped in the Portfolio lock; add a concurrent-trade test.
2. **Event-loop blocking** — sync SQLite or `litellm.completion` in `async def` freezes every SSE client. Use `acompletion` always; add an SSE-keeps-ticking-during-slow-LLM test. (See open decision on DB threading.)
3. **Priced-set sync skipped** — five mutation paths (watchlist add/remove, closing sell, reset, chat executor). Keep all in `Portfolio` methods, sync after commit; never call `source.remove_ticker()` from routes.
4. **Float and rounding errors** — dust positions, false "insufficient cash", fill price with more than 2 dp. Validate quantity with `Decimal` (max 4 dp), do trade math in `Decimal`, fill at `round(cache_price, 2)` (same as SSE), zero-check with half-unit tolerance.
5. **React re-render storm and chart jank** — external store, per-ticker selectors, animation off, throttle treemap and P&L live point. Decide the store architecture in the first frontend plan; retrofit cost is HIGH.

Also material: LLM strict-schema/timeout/retry configuration (never `drop_params`, no hidden retries, refusal and truncation map to 502); runaway AI trades (cap actions, normalize tickers, single-flight chat); static-mount shadowing and missing-dir import errors; Docker artifacts and secrets (`.dockerignore`, host `.venv` is macOS/Python 3.14); flaky E2E (`workers: 1`, reset in `beforeEach`, never `networkidle`).

Supply-chain note (carried as stated by PITFALLS.md, **not independently verified by the orchestrator**): PITFALLS.md cites LiteLLM compromises (1.82.7/1.82.8 in March 2026 and 1.107.0 on 2026-10-21) from LiteLLM's own security posts, Socket and Mend, and rates this as a documented-source claim without primary verification here. Recommendation regardless of verification: pin LiteLLM to an exact reviewed version (STACK.md suggests the 1.113.4 lock, which is newer than 1.107.0), commit `uv.lock`, use `uv sync --frozen` in Docker, and check advisories when bumping.

## Implications for Roadmap

Phase names follow PLAN.md section 13 with a foundation phase added. The roadmapper may renumber.

### Phase 1: Foundation fixes and backend scaffolding
**Rationale:** Small, unblocks everything; later routers and services all depend on the error format, transaction helper and config. Retrofitting any of these is churn.
**Delivers:** `config.py` with `FINALLY_DB_PATH` (read at call time, startup log of resolved path); `transaction(immediate=True)` + `busy_timeout`; `queries.py`; domain errors and `{"detail": str}` handlers (422 flattened, JSON 404 under `/api`, generic 500); `api/deps.py`, `api/system.py`; guarded static mount (only if dir exists); `create_app()`; `PRAGMA user_version`; single timestamp formatter; the PROJECT.md fixes (seed order by rowid or ms timestamps, `rich` isolation, version-first/serialize-once SSE, Massive 403 classification).
**Avoids:** wrong-DB tests (Pitfall 14), static shadowing and missing-dir pytest break (11), error-format drift.

### Phase 2: Portfolio, watchlist and history API
**Rationale:** The `Portfolio` service is the hub that chat, frontend panels and E2E all depend on. Building it before chat prevents two trade paths.
**Delivers:** `valuation.py` (null-propagating), `trading.py` (Decimal math, pure), `Portfolio` service (lock, post-commit sync, post-trade snapshot, reset in one transaction with one snapshot), all `/api/portfolio*` and `/api/watchlist*` routes, 60 s snapshot recorder (resilient to `None` prices), `GET /history` with time-spaced downsampling to at most 500 points.
**Addresses:** trade/reset/watchlist rules from PLAN sections 7-8.
**Avoids:** Pitfalls 1, 2, 3, 4, 5. Exit criterion: every PLAN section 8 shape and status code covered by an API test, including concurrent trades, held-ticker removal, 0.1+0.2 sequences, all-cash buy.

### Phase 3: Frontend market layer and shell (3a)
**Rationale:** Needs only the existing SSE stream, so it can run in parallel with Phase 2 and proves the "feels live" core value early.
**Delivers:** Next scaffold (export, Tailwind theme, Providers), `lib/api` client, ring buffer, `priceStream` singleton with CLOSED-state backoff, `marketStore`, formatters and test-id conventions, Header with status dot, Watchlist rows with FlashPrice and SVG Sparkline, MainChart, selected-ticker store.
**Uses:** Next 16.5.1, Tailwind 4.3.5, Zustand, Recharts, geist, Vitest.
**Avoids:** Pitfalls 8, 9, 12, 13.

### Phase 4: Frontend portfolio panels (3b)
**Rationale:** Needs Phase 2 endpoints and Phase 3 stores.
**Delivers:** `useLivePortfolio`, TradeBar, PositionsTable, Heatmap, PnlChart (time axis, live tail, gap breaks), watchlist add/remove, Reset modal, empty/loading/error states, mutation-to-refetch orchestration (designed to return changed tickers for later highlight). End by verifying the static export is served by FastAPI at port 8000.
**Avoids:** Pitfalls 10, 12; null-price rendering bugs.

### Phase 5: AI chat (backend then panel)
**Rationale:** Depends on `Portfolio` (Phase 2) and the refetch hooks (Phase 4). Mock first, real model second.
**Delivers:** `llm/` schema, `MockLLMClient` (same parse-and-execute path), `services/chat.py` (LLM call unlocked, watchlist before trades, per-action failure results, nothing stored on LLM failure), `LiteLLMClient` last with a real-model smoke test, chat routes, ChatPanel with receipts, retry, 503 notice, suggested prompts, "AI did this" highlight.
**Avoids:** Pitfalls 6, 7, 2 (LLM half); supply-chain pin.

### Phase 6: Snapshot cleanup
**Rationale:** Depends only on the snapshots table; independent and can run in parallel with Phases 3-5 or fold into Phase 2's tail.
**Delivers:** pure `keep_ids(rows, now)` with UTC-aligned slots (epoch math), single-transaction delete, hourly task plus startup run, idempotence tests.
**Avoids:** mixed-precision timestamp comparison trap.

### Phase 7: Packaging and E2E
**Rationale:** Depends on everything; mostly configuration because the mount was wired in Phase 1 and verified in Phase 4.
**Delivers:** multi-stage Dockerfile (pinned uv, `--frozen`, `FINALLY_DB_PATH`, `mkdir /app/db`, exec-form CMD, graceful-shutdown timeout), `.dockerignore`, compose with `name: finally-data`, start/stop scripts (127.0.0.1 only), `.env.example`, Playwright suite (`workers: 1`, reset in `beforeEach`, relational assertions, careful mock phrases).
**Avoids:** Pitfalls 15, 16, cache-header issue for `index.html`.

### Phase Ordering Rationale

- Error format, transaction helper and DB path come first because every later route and test uses them.
- `Portfolio` before chat: one rulebook for AI and manual actions.
- Frontend market layer is the parallel lane; portfolio panels wait for the API.
- Snapshot cleanup is independent; schedule it where capacity allows.
- Packaging last, but start the first end-to-end FastAPI-serves-export check in Phase 4 to de-risk it.

### Research Flags

Phases likely needing deeper research or a spike during planning:
- **Phase 3 (frontend market layer):** spike the dev-mode SSE path (Next rewrite proxy vs direct to :8000 with dev CORS) and finalize the external-store design before panel work. Evidence on proxy buffering is LOW.
- **Phase 5 (AI chat):** spike the pinned LiteLLM with `response_format` json_schema + `reasoning_effort="low"` + `timeout` + `num_retries=0` against `gpt-6-luna`; confirm strict-schema acceptance and the exception class raised on timeout. LiteLLM's GPT-6 page does not cover structured outputs or timeouts.
- **Phase 7 (E2E):** spike an SSE-disconnect mechanism that really drops the stream in Chromium (`setOffline` may not; `docker restart` or a test hook are fallbacks). Also confirm `node:26-slim` availability and that uvicorn does not buffer SSE.
- **Phase 4:** measure Recharts treemap/600-point performance with the React Profiler; throttle values are starting points.

Phases with standard patterns (skip research-phase):
- **Phase 1** and **Phase 2:** well-specified by PLAN.md and verified against repo code.
- **Phase 6:** pure function plus one transaction; testable in isolation.

## Open Decisions

These are unresolved and need an explicit decision, ideally recorded in PROJECT.md or the relevant phase CONTEXT before planning. Where researchers disagree, the disagreement is stated, not resolved.

1. **Price-flash trigger (researchers disagree).** PLAN.md section 10: flash when the price differs from the last one received. ARCHITECTURE.md and PITFALLS.md: flash when the displayed (rounded) price changes, because `direction` and raw prices can change without a visible difference. FEATURES.md: keep PLAN's rule unless the change is approved. Decide before Phase 3. Orchestrator note: the flash must not fire on first paint or reconnect snapshot under either rule.
2. **Missing price for a held ticker.** PLAN.md is silent on whether snapshots are skipped and `total_value` is `null` when any held ticker has no price. ARCHITECTURE.md recommends skip snapshot and return null total (header shows "—"); FEATURES.md recommends a partial total with a marker. Pick one rule shared by backend and frontend.
3. **Buy/Sell button colors.** PLAN says purple `#753991` for submit buttons; FEATURES.md recommends semantic green (Buy) and red (Sell), with purple for neutral submits (chat Send, Add ticker). Needs a UI-SPEC decision.
4. **LLM action caps and chat single-flight lock.** Not in PLAN.md. PITFALLS.md and ARCHITECTURE.md recommend caps (for example 10 trades and 10 watchlist changes), a notional sanity ceiling, and a per-user chat lock (frontend also disables Send while pending). These change observable behavior, so they need approval.
5. **DB access from async routes (researchers differ).** ARCHITECTURE.md: `async def` routes with inline sync SQLite (sub-millisecond, safer than threadpool, and needed to await the source). PITFALLS.md: `async def` with `run_in_threadpool`/`to_thread` for every DB unit of work. Both agree on `acompletion` and on awaiting `sync_priced_tickers` after commit. Decide one pattern in Phase 2 and test SSE keeps ticking.
6. **TanStack Query (researchers differ).** ARCHITECTURE.md recommends TanStack Query v5 for server state; STACK.md lists it under alternatives not worth adding (six endpoints, explicit refetch rule). Decide in Phase 3.
7. **Static serving mechanism.** STACK.md: `StaticFiles(html=True)` mounted last behind `is_dir()`. ARCHITECTURE.md: `app.frontend("/")` (FastAPI 0.138+), with the explicit `/api/{path:path}` JSON 404. Either works; verify `app.frontend` behavior on the locked 0.168.1 before choosing.
8. **Dev proxy strategy.** STACK.md: conditional Next `rewrites` in dev only. ARCHITECTURE.md and PITFALLS.md: avoid the proxy (direct to :8000 with dev-only CORS, or build and serve the export). Resolve in the Phase 3 spike.
9. **Stale-stream detection.** FEATURES.md: yellow after about 3 s of silence. PITFALLS.md: more than 5 s. ARCHITECTURE.md: do not infer staleness from silence (keep-alives are SSE comments; Massive EOD prices legitimately do not change). Also depends on the active source, which the frontend cannot see. Needs a decision (possibly a backend heartbeat event or a source field).
10. **LLM schema construction.** STACK.md and ARCHITECTURE.md: Pydantic model as `response_format` with all fields required and `extra="forbid"`. PITFALLS.md: hand-write the strict JSON schema dict and unit-test it. Compromise: Pydantic model plus a unit test asserting the emitted schema meets strict-mode rules.
11. **Fill price precision.** PITFALLS.md recommends `round(cache_price, 2)` (matches SSE). PLAN.md is silent. Needs confirmation because it affects stored prices and P&L.
12. **Frontend directory layout.** STACK.md scaffolds `--no-src-dir`; ARCHITECTURE.md uses `src/`. Cosmetic, but pick one before scaffolding.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Versions read from npm, PyPI, nodejs.org and Docker Hub on 2026-12-14. Integration details (Turbopack Tailwind loader, geist, SSE through dev proxy) are MEDIUM/LOW until run in this repo. |
| Features | MEDIUM | Web-standard behavior is HIGH; competitor conventions and AI-trading UX patterns are LOW-MEDIUM (blogs, press). Timing numbers are defaults to tune. |
| Architecture | HIGH (backend) / MEDIUM (libraries) | Backend wiring checked against existing code and a local sqlite3 experiment. Library API details from Context7 and docs. `app.frontend` introduction version is LOW on its own. |
| Pitfalls | MEDIUM-HIGH | Backend, SQLite and static serving verified in code and installed source. LLM, Next and Recharts from official docs. Playwright/EventSource and proxy buffering are LOW. LiteLLM supply-chain claims are unverified here. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

- **gpt-6-luna strict structured output via LiteLLM:** not documented on the GPT-6 page; resolve with the Phase 5 spike and a real smoke call. Budget for slower first-schema latency inside the 30 s timeout.
- **SSE through Next dev proxy and Playwright SSE disconnect:** LOW evidence; resolve with spikes in Phases 3 and 7 using `curl -N` and a real disconnect.
- **Recharts performance at 2 Hz with 600 points plus treemap:** measure in Phase 4 with the React Profiler.
- **`@tailwindcss/turbopack` stability:** stable only since 4.3.3; fall back to `@tailwindcss/postcss` if it misbehaves.
- **LiteLLM supply-chain claim:** unverified; pin exactly and check advisories regardless.
- **Massive-source behavior in the UI:** stale threshold, null prices and EOD data need a design decision (Open Decisions 2 and 9) and manual testing, since E2E uses the simulator only.
- **`app.frontend` on FastAPI 0.168.1:** confirm before choosing it over `StaticFiles`.
- **Python 3.14 local venv vs 3.12 image:** run tests on 3.12 so newer stdlib or syntax does not slip in.

## Sources

### Primary (HIGH confidence)
- Existing repo code and locks (`backend/app/**`, `backend/uv.lock`, `.planning/codebase/*`, `planning/PLAN.md`) — wiring, `connect()` behavior, simulator, caches.
- Local sqlite3 experiment — `in_transaction` is False after SELECT in legacy mode; True after `BEGIN IMMEDIATE`.
- npm registry, PyPI JSON API, nodejs.org dist index, Docker Hub tags (queried 2026-12-14) — all version pins.
- Installed Starlette/FastAPI source — `StaticFiles(html=True)`, GZip excludes `text/event-stream`.
- WHATWG SSE spec (EventSource reconnect semantics) — from established knowledge; verify in the frontend phase.
- LiteLLM GPT-6 notes (docs.litellm.ai/blog/gpt_6_sol_luna) — model string, v1.101.0, reasoning_effort, temperature caveat.

### Secondary (MEDIUM confidence)
- Context7: Next.js static exports and Vitest guide, Recharts (time axis, Treemap content, `responsive`), Tailwind v4, Zustand v5, TanStack Query invalidation, uv Docker guide, Playwright config, LiteLLM JSON mode and exception mapping.
- OpenAI Structured Outputs guide — strict-mode rules, refusals, first-schema latency.
- Robinhood, TradingView and UK FCA research notes; LangChain/CopilotKit tool-call rendering docs.

### Tertiary (LOW confidence, needs validation)
- Next.js SSE dev-proxy buffering discussions (vercel/next.js#48427) — avoid the proxy rather than rely on it.
- Playwright and EventSource offline/routing recipes — spike before relying on `setOffline`.
- Trading-UI pattern blogs, press coverage of AI-broker copilots, Robinhood confetti removal (not re-verified).
- LiteLLM compromise reports (Socket, Mend, LiteLLM security posts) — carried from PITFALLS.md, not independently verified here.

---
*Research completed: 2026-12-14*
*Ready for roadmap: yes*
