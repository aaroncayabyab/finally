# Roadmap: FinAlly

## Overview

The market-data core (simulator, Massive poller, price cache, SSE stream, SQLite init) already exists. This roadmap builds the rest of `planning/PLAN.md` in horizontal layers, following its suggested build order (§13). First the complete non-chat backend: the existing-code fixes, a single Portfolio service that owns every write, and the portfolio, watchlist, history and snapshot-cleanup APIs. Then the full trading workstation frontend on top of that API and the live stream. Then the AI copilot, backend and panel together, reusing the same Portfolio service so AI and manual trades follow one rulebook. Finally Docker packaging, start/stop scripts and the Playwright suite that proves every PLAN.md §12 scenario. The core value ("buy 10 NVDA" executing live in a polished, streaming UI) lands at the end of Phase 3. Phase 4 makes it one command away for anyone who clones the repo.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Backend Trading API** - Fixes, shared Portfolio service, portfolio/trade/watchlist/reset/history endpoints, snapshots and cleanup (completed 2026-12-15)
- [x] **Phase 2: Trading Workstation UI** - Live dark-fintech frontend: watchlist, main chart, heatmap, P&L chart, positions, trade bar, header and reset (completed 2026-12-15)
- [x] **Phase 3: AI Trading Copilot** - LLM chat (mock first, then gpt-6-luna) that auto-executes trades and watchlist changes, plus the chat sidebar (completed 2026-12-16)
- [x] **Phase 4: Packaging & E2E Verification** - Docker image, volume, start/stop scripts, compose, and complete unit + Playwright coverage (completed 2026-12-16)

## Phase Details

### Phase 1: Backend Trading API
**Goal**: A user (or script) can trade, manage the watchlist, reset the account and read portfolio history over HTTP. Every PLAN.md §7-8 rule is enforced by one shared service layer, and the price stream keeps ticking throughout.
**Depends on**: Nothing
**Requirements**: FIX-01, FIX-02, FIX-03, FIX-04, FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, FOUND-06, PORT-01, PORT-02, PORT-03, PORT-04, PORT-05, PORT-06, PORT-07, PORT-08, WATCH-01, WATCH-02, WATCH-03, WATCH-04, SNAP-01, SNAP-02, SNAP-03, SNAP-04
**Success Criteria** (what must be TRUE):
  1. A user can buy and sell through `POST /api/portfolio/trade` at the cached price rounded to cents. `GET /api/portfolio` then shows the correct cash, quantity, weighted average cost and unrealized P&L, and a position disappears when sold to zero. Rejections return 400 (insufficient cash or shares, no price) or 422 (bad ticker, side or quantity). Every error, including unknown `/api/*` paths, has a `{"detail": "<string>"}` JSON body
  2. A user can add a ticker (normalized and validated; a duplicate is a no-op) and remove one (204, or 404 if absent). With the simulator, a newly added ticker appears in the SSE stream right away. A held ticker keeps streaming after it is removed from the watchlist, or when it was bought without being watched
  3. Reset returns $10,000 cash, no positions and the default watchlist in PLAN.md order (as a fresh database also seeds it) with a single history snapshot. `GET /api/portfolio/history` returns at most 500 time-spaced points, oldest first, including the first and latest. Snapshots are recorded every 60 s and after each trade, and are skipped with a `null` total when a held ticker has no price. The cleanup task thins old rows by age tier and changes nothing on a second run
  4. Two overlapping trades can never both pass the same cash or share check. The SSE stream keeps ticking at ~500 ms while trades, resets and snapshots run, and serializes each tick once however many clients are connected
  5. The server starts and runs with runtime dependencies only (no `rich`), with or without a frontend build present. When an export exists it is served at `/` on the same origin, and `/api/*` takes precedence. The database path is configurable, and tests never touch the developer's `db/finally.db`. An invalid Massive key is logged as an authentication or configuration error, not as a rate limit
**Plans:** 8/8 plans complete

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Tracer: POST /api/portfolio/trade end-to-end through Portfolio + BEGIN IMMEDIATE; DB path config, test isolation, PLAN-order seeding, user_version
- [x] 01-02-PLAN.md — Market fixes: SSE serialize-once per version, Massive 401/403/429 log classification, rich-free runtime, dependency floors
- [x] 01-03-PLAN.md — Pure snapshot math (tiered keep_ids, time-spaced downsampling) and the run_periodic background runner

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-04-PLAN.md — Exhaustive trade-rule tests plus overlapping-trade and event-loop responsiveness proofs
- [x] 01-05-PLAN.md — {"detail": str} error contract, /api JSON 404 catch-all, D-01 Origin guard, static frontend serving, app logging

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-06-PLAN.md — GET /api/portfolio valuation with nulls, watchlist list/add/remove routes, post-commit priced-set sync

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-07-PLAN.md — Snapshots after trades and every 60 s, reset, history endpoint, hourly cleanup, lifespan-owned tasks

**Wave 5** *(gap closure; blocked on Wave 4 completion)*
- [x] 01-08-PLAN.md — Gap CR-01: cap trade quantity at MAX_QUANTITY (422 in TradeRequest, TradeRejected in apply_trade) so 1e24+ never returns 500
**Notes**:
  - Folds in research's "foundation" and "snapshot cleanup" phases (PLAN.md §13 steps 2 and 5). Build in order: foundation first (error handlers, `BEGIN IMMEDIATE` transaction helper, DB path config, the four fixes), then the Portfolio service, then routes and background tasks.
  - Open decisions to settle in planning: DB access from async routes (inline sync SQLite vs `to_thread`; research Open Decision 5), and the static serving mechanism (`StaticFiles(html=True)` vs `app.frontend` on FastAPI 0.168.1; Open Decision 7).
  - Standard patterns, verified against the repo. No research spike needed.

### Phase 2: Trading Workstation UI
**Goal**: A user who opens the app sees a polished, live, dark "modern fintech" workstation, and can watch prices, trade, manage the watchlist and reset without leaving the UI.
**Depends on**: Phase 1
**Requirements**: UI-01, UI-02, UI-03, UI-04, UI-05, UI-06, UI-07, UI-08, UI-09, MKT-01, MKT-02, MKT-03, MKT-04, PFUI-01, PFUI-02, PFUI-03, PFUI-04
**Success Criteria** (what must be TRUE):
  1. A user opens the backend-served app at `http://localhost:8000` and sees the default watchlist. Prices are live and flash green or red only when the displayed price changes (never on first paint or after a reconnect), with daily change % and sparklines filling in. A ticker is selected by default, and clicking another switches the main chart (time axis, "warming up" while sparse)
  2. The header shows a live total value, the cash balance and a connection dot that turns green, yellow or red. If the backend drops and comes back, the app reconnects on its own with backoff, without a page reload
  3. A user can buy and sell from the trade bar (green Buy, red Sell, client validation, locked while in flight, inline server errors). The positions table, the heatmap (sized by weight, colored by P&L, stable layout) and the header total then update. All live values are computed in the browser from the stream
  4. The P&L chart plots total value on a true time scale and ends at the live header total. A user can add and remove watchlist tickers from the panel, with inline errors, and can reset after confirming in a dialog, after which every panel shows the fresh state
  5. Every panel has deliberate loading, empty and error states. Numbers use tabular figures, explicit signs and "—" for missing prices. The theme uses PLAN.md's colors in the approved modern-fintech style, motion respects `prefers-reduced-motion`, and the layout is desktop-first and still usable on a tablet
**Plans:** 14/14 plans complete (4 gap-closure plans pending)

Plans:
**Wave 1**
- [x] 02-01-PLAN.md — Tracer: Next.js 16 static export served by FastAPI with live watchlist prices through the account store, market store and reference-counted EventSource; store and backoff tests

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02-02-PLAN.md — Design system: theme and motion tokens with reduced-motion overrides, shared formatters, primitives, toasts, status pill, dialog
- [x] 02-03-PLAN.md — Account logic: browser valuation matching the backend, mutation actions with refetch, last-request-wins server state, validation, selection store
- [x] 02-04-PLAN.md — Security headers on every backend response (anti-framing, nosniff, SSE-safe) and the documented dev loop

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02-05-PLAN.md — Workstation shell: responsive grid, every panel frame with skeletons, default selection, toast mount, chat slot, shared chart cadence constants and throttle hook
- [x] 02-06-PLAN.md — Live price components (FlashPrice, ChangeChip, Sparkline) and the finished watchlist with add, remove, selection and render isolation

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 02-07-PLAN.md — Header live totals, positions table and trade bar (validation, in-flight lock, prefill, verbatim errors)
- [x] 02-08-PLAN.md — Time-series charts: selected-ticker main chart and portfolio value chart with live tail and 60 s refresh
- [x] 02-09-PLAN.md — Stable P&L heatmap: frozen treemap layout, throttled colors, SVG tiles, tooltip, legend, selection, empty state

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 02-10-PLAN.md — Confirmed reset, Recharts profiler spike that tunes the chart cadences, stream-resilience and phase conformance tests, full gate

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 02-11-PLAN.md — Gap CR-01: P&L line breaks follow the backend's thinning tiers and downsample step (3x expected spacing, 5 min floor), so multi-day history draws; isolated snapshots draw as dots
- [x] 02-12-PLAN.md — Gap WR-01 and WR-05: removing the selected row selects the row that took its place with the full Workstation mounted; watchlist row with a real select button and no nested controls
- [x] 02-13-PLAN.md — Gap WR-03 and WR-02: header leaves its skeletons after an empty first SSE event; the main-chart price never flashes on a ticker switch

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 02-14-PLAN.md — Gap WR-04: server P&L from the reported 4 dp average so browser and server agree to the cent; UI-SPEC amendments; full gates and static export rebuild
**UI hint**: yes
**Notes**:
  - Run `/gsd-ui-phase` first; its UI-SPEC is the design contract for this phase and the chat panel in Phase 3.
  - Spike: the dev-mode SSE path (Next rewrite proxy vs direct to :8000 with dev-only CORS vs building and serving the export). Verify with `curl -N` before panel work (research Open Decision 8; evidence on proxy buffering is LOW).
  - Spike: Recharts performance (600-point main chart and treemap at ~2 Hz) measured with the React Profiler. Throttle values are only starting points.
  - Decide in the first plan: the external price-store design (Zustand vs `useSyncExternalStore`), TanStack Query or not (Open Decision 6), the stale-stream rule for the yellow dot (Open Decision 9) and the `src/` layout (Open Decision 12). Retrofitting the store is costly.
  - The market layer (scaffold, stream, store, watchlist, main chart) needs only the existing SSE stream, so its plans can start before Phase 1's routes are finished.
  - Design the mutation-then-refetch helpers to return the changed tickers, so Phase 3's "AI did this" glow can hook in.

### Phase 3: AI Trading Copilot
**Goal**: A user can tell the AI "buy 10 NVDA" in the chat sidebar and watch the trade execute, the receipt appear inline and the position, heatmap and header update at once. The AI follows the same trading rules as manual trades.
**Depends on**: Phase 1, Phase 2
**Requirements**: CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, CHAT-06, CHAT-07, CHAT-08, CHAT-09, CHATUI-01, CHATUI-02, CHATUI-03, CHATUI-04, CHATUI-05
**Success Criteria** (what must be TRUE):
  1. In the docked, collapsible chat sidebar, a user sends a message and sees a loading indicator, with Send disabled, while prices keep streaming. They receive a reply, and the conversation survives a page refresh
  2. When the AI is asked to buy, sell, add or remove, it runs watchlist changes first and then trades, in order and independently, through the same validation as manual trades. Each action appears inline as a receipt (ticker, side, quantity, fill price, status) or as a failure with its reason. The affected row or tile glows briefly while the portfolio panels refresh
  3. With `LLM_MOCK=true` and no API key, PLAN.md's keyword table drives deterministic replies through the same execution path (e.g. "sell" with nothing held shows an inline failure). With a real key, `gpt-6-luna` replies through strict structured output that draws on the live portfolio context and the last 20 messages
  4. When the LLM call fails, times out or returns malformed output, nothing is executed or stored. The API returns 502 or 504, and the user's message is marked failed with a Retry option. Without `OPENAI_API_KEY` (and not in mock mode), chat returns 503, the panel shows a persistent notice, and the rest of the app keeps working
  5. One reply never executes more than 10 trades or 10 watchlist changes; the extras are reported as failed. A second chat request sent while one is in progress waits or is rejected cleanly and never double-executes
**Plans:** 10/10 plans complete (1 gap-closure plan pending)

Plans:
**Wave 1**
- [x] 03-01-PLAN.md — Backend tracer: mock "buy 1 AAPL" through POST /api/chat, ChatService, MockLLMClient and Portfolio.apply_chat_turn to stored rows; GET /api/chat; 503 path, mock rows over HTTP, validation and import-cycle guard
- [x] 03-02-PLAN.md — Frontend tracer: chat panel in the workstation slot, chat store and endpoints; send, reply with receipt, portfolio refetch, history on mount (mocked HTTP, same wire contract)
- [x] 03-03-PLAN.md — "AI did this" glow: shared highlight store and useGlow hook, cell-tint and SVG-overlay utilities with reduced-motion variants, watchlist manual glow moved onto the store

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 03-04-PLAN.md — Backend contract: prompt with portfolio context and last 20 messages, mock-table and factory unit tests, caps of 10, ordered independent execution and the D-3 invariant, nothing stored on failure, 409 single flight, strict schema from LLMReply
- [x] 03-05-PLAN.md — Chat store: retry, reset generation, 45 s timeout reconcile, 503 latch, formatChatTime, reset clears the chat

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 03-06-PLAN.md — Chat UI: Panel title icon, MessageList, ChatMessage, Receipt and Composer with every UI-SPEC state

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 03-07-PLAN.md — Layout: docked panel with persisted rail at xl, drawer and header toggle below, header wrap fix

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 03-08-PLAN.md — Integration: glow and hidden-panel toast after replies, live-region conformance, dev proxyTimeout

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 03-09-PLAN.md — Real model last: litellm==1.113.4 locked without install, blocking human supply-chain review, LiteLLMClient with verified call shape and 502/504 mapping, opt-in smoke run, phase gate
- [x] 03-10-PLAN.md — Gap CR-01 (gap closure): reconcile finds a stored turn in the fresh GET /api/chat rows (send-time snapshot, normalized text, window only without a loaded history) instead of a browser-side index, so after a failed history load a stored turn is never offered for Retry; history-error tests and CHATUI-04 edges
**UI hint**: yes
**Notes**:
  - Build the mock LLM client and the execution path first and the real model last, with a real-model smoke call.
  - Spike: the pinned LiteLLM `acompletion` with a strict `response_format` json_schema, `reasoning_effort="low"`, `timeout=30` and `num_retries=0` against `gpt-6-luna`. Confirm that the strict schema is accepted and which exception class a timeout raises (LiteLLM's GPT-6 notes don't cover either).
  - Open Decision 10: a Pydantic model as `response_format` plus a unit test that the emitted schema meets strict-mode rules, vs a hand-written schema dict.
  - Pin LiteLLM to an exact reviewed version with a frozen lockfile (supply-chain note in research SUMMARY.md).
  - Candidate for `/gsd-ai-integration-phase` (AI-SPEC) before planning.

### Phase 4: Packaging & E2E Verification
**Goal**: Anyone who clones the repo can start the full app with one command, their data persists across container rebuilds, and automated suites prove every PLAN.md §12 scenario.
**Depends on**: Phase 1, Phase 2, Phase 3
**Requirements**: PKG-01, PKG-02, PKG-03, PKG-04, PKG-05, TEST-01, TEST-02, TEST-03, TEST-04
**Success Criteria** (what must be TRUE):
  1. On a clean machine, `scripts/start_mac.sh` (or `scripts/start_windows.ps1`) creates `.env` from `.env.example` if it's missing, builds the image if needed (or with `--build`), serves the app at `http://127.0.0.1:8000` only and prints the URL. Running it again is safe, and `docker compose up` gives the same result with the same volume
  2. Trades, positions and the watchlist survive stopping, removing and rebuilding the container. The stop scripts never remove the `finally-data` volume
  3. Without an OpenAI key in `.env`, the containerized app works fully except chat, which shows its 503 notice. The image contains no `.env`, `node_modules` or local database
  4. The Playwright suite in `test/` passes against a fresh container (no volume, `LLM_MOCK=true`, simulator). It covers fresh start, add and remove ticker, buy, sell, heatmap and P&L chart, mocked chat with an inline trade, an inline failure and history after refresh, reset, and SSE reconnection
  5. Backend pytest and frontend Vitest cover every PLAN.md §12 unit scenario, and all suites pass with clean backend lint
**Plans:** 5/5 plans complete

Plans:
**Wave 1**
- [x] 04-01-PLAN.md — Tracer: start_mac.sh builds the multi-stage image and runs it loopback-only on finally-data, stop_mac.sh keeps the data across a rebuild; .dockerignore, .gitattributes; SIGTERM flag ends SSE streams so docker stop is fast and clean

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 04-02-PLAN.md — Windows start/stop scripts, docker-compose.yml on the same named volume and loopback port, .env.example literal-values note, README run and test instructions, PLAN.md §12 unit coverage audit (TEST-01, TEST-02)
- [x] 04-03-PLAN.md — Playwright harness in test/ owning throwaway finally-e2e containers (mock LLM and no key), blocking human review of the npm lock before install, fresh-start scenario

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 04-04-PLAN.md — E2E scenarios: watchlist add/remove, buy, sell, heatmap and P&L chart, mocked chat with inline trade, failure and history after reload, reset, SSE reconnection (held route and real restart), no-key container

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 04-05-PLAN.md — Opt-in packaging suite (image audit, persistence across rebuild, real scripts, compose parity) and the final gate across every suite (TEST-04), with end-of-phase human checks
**Notes**:
  - Unit tests are written in each earlier phase alongside the code. TEST-01 and TEST-02 here are the completeness audit against PLAN.md §12 and fill any gaps.
  - Spike: an SSE disconnect that really drops the stream in Chromium (`setOffline` may not; fallbacks are `docker restart` or a test hook).
  - Confirm that `node:26-slim` is available and that uvicorn does not buffer SSE inside the container.
  - Playwright: `workers: 1`, reset in `beforeEach`, relational assertions, never `networkidle`.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Backend Trading API | 8/8 | Complete    | 2026-12-15 |
| 2. Trading Workstation UI | 14/14 | Complete    | 2026-12-15 |
| 3. AI Trading Copilot | 10/10 | Complete    | 2026-12-16 |
| 4. Packaging & E2E Verification | 5/5 | Complete    | 2026-12-16 |
