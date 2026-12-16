# FinAlly — AI Trading Workstation

## What This Is

FinAlly (Finance Ally) is an AI-powered trading workstation that streams live market data, lets users trade a simulated $10,000 portfolio, and has an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It runs as a single Docker container on `localhost:8000` with no login. It is a portfolio piece: someone who clones the repo and runs it should be impressed by how it looks, how live it feels, and how clean the code is.

The full specification is `planning/PLAN.md`. This project builds **everything** in it, to a production-ready and visually polished standard.

## Current State

**v1.0 MVP shipped 2026-12-16.** All of `planning/PLAN.md` is built. That covers the trading API, the live workstation UI, the AI copilot (mock and `gpt-6-luna`), the Docker packaging with start/stop scripts and compose, and the PLAN.md §12 unit and Playwright suites. See `.planning/MILESTONES.md` and `.planning/milestones/v1.0-ROADMAP.md`.

## Next Milestone Goals

Not defined yet; start with `/gsd-new-milestone`. Candidates carried from v1.0 are listed under Active below: UI polish found in UAT and a handful of low-severity review items.

## Core Value

Telling the AI "buy 10 NVDA" and watching the trade execute, the position appear and the portfolio visuals update instantly, on top of a live, streaming, polished interface.

## Requirements

### Validated

<!-- Inferred from existing code (see .planning/codebase/). -->

- ✓ FastAPI app with lifespan wiring, single-worker in-process design — existing, pre-v1.0 (`backend/app/main.py`)
- ✓ SQLite schema for all six PLAN.md tables, idempotent init and default seed ($10k cash, 10-ticker watchlist) — existing, pre-v1.0 (`backend/app/database/`)
- ✓ Abstract `MarketDataSource` interface, chosen at startup from `MASSIVE_API_KEY` — existing, pre-v1.0 (`backend/app/market/interface.py`, `factory.py`)
- ✓ GBM market simulator: ~500 ms ticks, correlated sector moves, random events, realistic seeds, deterministic seed prices for arbitrary tickers — existing, pre-v1.0 (`backend/app/market/simulator.py`, `seeds.py`)
- ✓ Massive (Polygon.io) REST poller with snapshot and end-of-day modes, retry and backoff — existing, pre-v1.0 (`backend/app/market/massive_source.py`)
- ✓ In-memory versioned price cache (price, previous, reference, timestamp) — existing, pre-v1.0 (`backend/app/market/cache.py`)
- ✓ SSE stream `GET /api/stream/prices` with full state on connect and one event per tick — existing, pre-v1.0 (`backend/app/market/stream.py`)
- ✓ Ticker normalization (uppercase, 1–5 letters, optional class suffix) — existing, pre-v1.0 (`backend/app/market/tickers.py`)
- ✓ Priced-ticker set = watchlist ∪ open positions helper — existing, pre-v1.0 (`backend/app/services/pricing.py`, not yet wired to routes)
- ✓ `GET /api/health` — existing, pre-v1.0
- ✓ Backend test suite (102 passing, ruff clean) — existing, pre-v1.0 (`backend/tests/`)
- ✓ Watchlist seeds in PLAN.md's order; bad Massive key (401/403) reported as auth error; SSE serializes once per version; runtime is free of `rich` — v1.0 (Phase 1)
- ✓ Portfolio, trade (one transaction, every PLAN.md rule), history (≤500 time-spaced points), reset and watchlist CRUD endpoints with priced-ticker sync — v1.0 (Phase 1)
- ✓ Snapshots every 60 s and after each trade; tiered, idempotent snapshot cleanup at startup and hourly — v1.0 (Phase 1)
- ✓ One `{"detail": "..."}` error format with PLAN.md status codes; static frontend served from the same origin — v1.0 (Phase 1)
- ✓ Workstation UI in a modern fintech style: header (live total, cash, connection status, reset with confirmation), watchlist with flashing prices, change % and SVG sparklines, add/remove — v1.0 (Phase 2)
- ✓ Main chart for the selected ticker from the shared ring buffer; portfolio heatmap; P&L chart on a true time scale ending at the live total; positions table; trade bar — v1.0 (Phase 2)
- ✓ Loading, empty, disconnected and error states in every panel; reduced-motion support; static export served by FastAPI — v1.0 (Phase 2)
- ✓ AI chat: LiteLLM → `gpt-6-luna` (exact pin 1.113.4, frozen lock), structured outputs, `reasoning_effort="low"`, 30 s timeout; portfolio context plus the last 20 messages; watchlist changes then trades auto-executed, each LLM trade validated by `TradeRequest`; results stored — v1.0 (Phase 3)
- ✓ Chat history endpoint, deterministic `LLM_MOCK=true` table, clean 502/503/504 with nothing executed or stored on failure — v1.0 (Phase 3)
- ✓ AI chat panel: history restore, loading state, inline receipts and failures, Retry, "AI did this" glow on watchlist row, position row and heatmap tile, no-key notice — v1.0 (Phase 3)
- ✓ Multi-stage Dockerfile (Node export → Python 3.12 + uv, single worker), `.dockerignore` keeping `.env`/dbs/venvs/node_modules out, `finally-data` volume, 127.0.0.1-only publishing — v1.0 (Phase 4)
- ✓ Idempotent start/stop scripts for macOS/Linux and Windows PowerShell 5.1, docker-compose on the same container/volume/port, stale-image warning via revision label — v1.0 (Phase 4)
- ✓ Clean shutdown with browsers connected: a chained SIGTERM flag ends open SSE streams, so `docker stop` exits 0 in under a second — v1.0 (Phase 4)
- ✓ PLAN.md §12 unit coverage audited (backend pytest + frontend Vitest, 137 verified citations) — v1.0 (Phase 4)
- ✓ Playwright E2E suite (33 tests: every §12 scenario incl. SSE restart and no-key 503) plus an opt-in packaging project (8 tests) against throwaway `finally-e2e*` containers — v1.0 (Phase 4)

### Active

Candidates for the next milestone (carried from v1.0; none block the shipped product):

**UI polish (Phase 2 and 3 UAT observations, passed by the user):**
- [ ] Header overflow: tablet at 768–900 px, and 1024 px with a 7-figure total (Reset account off-screen)
- [ ] Chat: receipt fill price ellipsized at the 376 px dock; composer scrollbar after a two-line message; faint, truncated 503 placeholder
- [ ] Positions table % Change behind a horizontal scroll at 1280×720 with chat open
- [ ] Heatmap labels crowd at 15 positions; charts repeat time-axis labels; P&L y-axis can dip below $0 after a large jump
- [ ] Focus drops to body after removing a watchlist row by keyboard; missing favicon (404)

**Low-severity review items:**
- [ ] Phase 2 WR-01: back-to-back watchlist removals can apply a stale selection
- [ ] Phase 2 WR-02: P&L ~1¢ off cash spent for multi-lot positions (fixing it changes the PLAN.md §8 shape; needs a decision)
- [ ] Phase 1 IN-01: a post-commit price-sync exception can 500 an already-committed write; IN-02: `transaction()` ROLLBACK can mask the original error

### Out of Scope

- Cloud deployment and Terraform for App Runner — stretch goal in PLAN.md, not chosen; would also need access control
- Authentication and multi-user — PLAN.md says single user, no login; the schema keeps `user_id` for the future
- Limit orders, order book, fees, realized P&L — PLAN.md: market orders only, unrealized P&L only
- Token-by-token chat streaming — PLAN.md: a complete JSON response plus a loading indicator is enough
- Server-side price history endpoint — PLAN.md: the frontend ring buffer is the only history
- WebSockets — PLAN.md picks SSE

## Context

- **Shipped v1.0** (2026-12-14 → 2026-12-16): 4 phases, 37 plans, ~348 commits. About 3.7k lines of Python in `backend/app` with 6.4k lines of backend tests; 15.9k lines of TypeScript in `frontend/` (app and Vitest); 1.8k lines of Playwright in `test/`.
- **Stack as built:** FastAPI 0.168 + uv, SQLite with `BEGIN IMMEDIATE` units through one locked Portfolio service, Next.js 16 static export with Tailwind 4, Zustand and Recharts 3, LiteLLM 1.113.4 (exact pin), multi-stage Docker image.
- **Verification at close:** Phase 1 and 2 VERIFICATION.md reports were flagged stale at close, because Phases 3–4 changed files they cover; the close was an override. Phases 3–4 verified as passed, every UAT passed, all phase SECURITY.md threats closed, and the full unit and E2E gates were green at Phase 4.
- **Brownfield origin.** The market data component predates v1.0; see `planning/MARKET_DATA_SUMMARY.md` and `.planning/codebase/` (codebase maps date from before v1.0).
- **Course capstone origin.** It's built by orchestrated coding agents, and `planning/PLAN.md` is the shared contract. It's also intended as a public portfolio piece.
- **Wow factors for someone who clones it:** (1) the AI executes trades live, (2) the interface feels live and streaming (flashes, filling sparklines, a ticking total), (3) the codebase is clean, well tested and documented.
- **Known tech debt** is listed under Active above; the pre-v1.0 gaps in `.planning/codebase/CONCERNS.md` (the four fixes, the error format, API-boundary ticker validation) were closed in Phase 1.

## Constraints

- **Tech stack:** FastAPI + uv (Python 3.12), SQLite, Next.js static export with TypeScript, Tailwind, Recharts, EventSource SSE, LiteLLM ≥ v1.101.0 → `gpt-6-luna` — fixed by PLAN.md
- **Deployment:** single container, single port (8000), single uvicorn worker — the price cache lives in process memory
- **Security:** always publish on `127.0.0.1` — there's no login, and anyone reaching the port can spend OpenAI credit
- **Contract:** API shapes, status codes, trade rules, snapshot rules and the mock-LLM table follow PLAN.md exactly — they are the shared contract between agents and the E2E tests
- **Without an OpenAI key:** the app runs fully apart from chat, which returns a clear 503

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Build all of PLAN.md | The user wants the full spec delivered | ✓ Validated — v1.0 shipped 2026-12-16 |
| "Modern fintech" look overrides PLAN.md's "Bloomberg terminal" wording | User choice: a Robinhood/TradingView feel (spacious, rounded panels, smooth animation, glow accents) while keeping every PLAN.md panel and the color scheme | ✓ Validated — Phase 2 |
| "Production ready" = robust error handling + full test coverage | User choice; packaging is built as in PLAN.md, cloud deploy excluded | ✓ Validated — Phase 4 |
| Fix the four existing-code concerns as part of this project | User choice; small and best done before routes build on them | ✓ Validated — v1.0 (Phase 1) |
| Flash on the displayed (rounded) price, never on first paint or reconnect | Raw-price changes can be invisible; deviates from PLAN.md §10 (MKT-02) | ✓ Validated — Phase 2 |
| Skip the snapshot and return a null total when a held ticker has no price | PLAN.md is silent; avoids recording wrong values (SNAP-02) | ✓ Validated — v1.0 (Phase 1) |
| Green Buy / red Sell; purple for other submit buttons | Trading convention; deviates from PLAN.md's purple submit buttons (PFUI-04) | ✓ Validated — Phase 2 |
| AI guard rails: ≤10 trades and ≤10 watchlist changes per reply, one chat at a time | Not in PLAN.md; limits runaway or hallucinated actions (CHAT-08, CHAT-09) | ✓ Validated — Phase 3 |
| Fill at the cached price rounded to cents | PLAN.md is silent; matches what the screen shows (PORT-05) | ✓ Validated — v1.0 (Phase 1; drift accepted as D-1) |
| Pin LiteLLM to an exact version, install with a frozen lockfile | Research reports a malicious release (1.107.0) inside PLAN.md's `>=1.101.0` range; unverified, but pinning is safe either way | ✓ Validated — Phase 3 (`litellm==1.113.4`, 83-package lock human-approved) |
| v1 extras: "AI did this" glow, gradients + glow; other research extras deferred to v2 | User choice | ✓ Validated — Phase 3 (glow on three surfaces, reduced-motion static variant) |
| Accept Retry-after-lost-response residuals WR-07 (server clock >~59 s behind browser) and WR-08 (reconcile re-read fails) while history is unloaded | Plan already accepted them as T-03-35 / T-03-37; edge cases on a single-user localhost app | ✓ Accepted — Phase 3 UAT |
| Accept per-trade cent rounding of cash (UAT D-1) | Simulated money; drift is at most ~½¢ per trade and only with tiny fractional quantities; extends AR-01 / T-01-13 | ✓ Accepted — Phase 1 |
| Accept DNS-rebinding residual risk past the Origin guard, no Host allowlist (UAT D-2) | App binds to 127.0.0.1 only; cross-origin CSRF is already blocked with 403 | ✓ Accepted — Phase 1 |
| P&L chart gaps follow the backend thinning tiers and downsample step, not a fixed 5-minute rule | A fixed threshold blanked thinned history older than a day (Phase 2 CR-01) | ✓ Validated — Phase 2 |
| Browser and server value unrealized P&L from the reported 4 dp quantity and avg_cost | Keeps the UI and `GET /api/portfolio` identical; leaves up to ~1¢ difference against cash actually spent (review WR-02, open) | ✓ Decided — Phase 2 |
| `Portfolio.trade` callers must pass `TradeRequest`-validated input; Phase 3 owns validating LLM trades (UAT D-3) | Only caller in Phase 1 is the HTTP route behind `TradeRequest`; fix the misleading docstring and carry the rule into CHAT-04 | ✓ Validated — Phase 3 (chat executor validates; docstring fixed) |
| Container runs as root (T-04-06 / AR-04-01) | Existing `finally-data` volume holds a root-owned database and the port is loopback-only; revisit before any cloud deployment | ✓ Accepted — Phase 4 |
| E2E and packaging suites touch only `finally-e2e*` containers/volumes on ports ≠ 8000 | Running tests must never reset or delete the user's real account | ✓ Validated — Phase 4 |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-16 after v1.0 milestone*
