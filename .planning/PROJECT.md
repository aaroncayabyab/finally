# FinAlly — AI Trading Workstation

## What This Is

FinAlly (Finance Ally) is an AI-powered trading workstation that streams live market data, lets users trade a simulated $10,000 portfolio, and has an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It runs as a single Docker container on `localhost:8000` with no login. It is a portfolio piece: someone who clones the repo and runs it should be impressed by how it looks, how live it feels, and how clean the code is.

The full specification is `planning/PLAN.md`. This project builds **everything** in it, to a production-ready and visually polished standard.

## Core Value

Telling the AI "buy 10 NVDA" and watching the trade execute, the position appear and the portfolio visuals update instantly, on top of a live, streaming, polished interface.

## Requirements

### Validated

<!-- Inferred from existing code (see .planning/codebase/). -->

- ✓ FastAPI app with lifespan wiring, single-worker in-process design — existing (`backend/app/main.py`)
- ✓ SQLite schema for all six PLAN.md tables, idempotent init and default seed ($10k cash, 10-ticker watchlist) — existing (`backend/app/database/`)
- ✓ Abstract `MarketDataSource` interface, chosen at startup from `MASSIVE_API_KEY` — existing (`backend/app/market/interface.py`, `factory.py`)
- ✓ GBM market simulator: ~500 ms ticks, correlated sector moves, random events, realistic seeds, deterministic seed prices for arbitrary tickers — existing (`backend/app/market/simulator.py`, `seeds.py`)
- ✓ Massive (Polygon.io) REST poller with snapshot and end-of-day modes, retry and backoff — existing (`backend/app/market/massive_source.py`)
- ✓ In-memory versioned price cache (price, previous, reference, timestamp) — existing (`backend/app/market/cache.py`)
- ✓ SSE stream `GET /api/stream/prices` with full state on connect and one event per tick — existing (`backend/app/market/stream.py`)
- ✓ Ticker normalization (uppercase, 1–5 letters, optional class suffix) — existing (`backend/app/market/tickers.py`)
- ✓ Priced-ticker set = watchlist ∪ open positions helper — existing (`backend/app/services/pricing.py`, not yet wired to routes)
- ✓ `GET /api/health` — existing
- ✓ Backend test suite (102 passing, ruff clean) — existing (`backend/tests/`)

### Active

**Existing-code fixes (from `.planning/codebase/CONCERNS.md`):**
- [ ] Watchlist seeds in PLAN.md's order, not alphabetically
- [ ] A bad Massive API key (403) is reported as an auth/configuration error, not misclassified
- [ ] The SSE loop no longer copies the full snapshot separately for every client on every tick
- [ ] Shipped code doesn't import the dev-only `rich` dependency (or it's isolated so production never needs it)

**Backend API (PLAN.md §7–8):**
- [ ] Portfolio endpoint: positions, cash, total value, unrealized P&L
- [ ] Trade endpoint: market orders with every PLAN.md trade rule, in one transaction
- [ ] Portfolio history endpoint: at most 500 points, spaced by time
- [ ] Reset endpoint: restores the seeded state in one transaction, records a snapshot
- [ ] Watchlist CRUD with ticker validation, priced-ticker sync on add and remove
- [ ] Portfolio snapshots every 60 s and after each trade
- [ ] Snapshot cleanup task: tiered thinning, startup and hourly, idempotent
- [ ] One error format (`{"detail": "..."}`) with PLAN.md status codes, including the validation-error override
- [ ] Static frontend served from the same origin

**AI chat (PLAN.md §9):**
- [ ] LiteLLM → OpenAI `gpt-6-luna`, structured outputs, `reasoning_effort="low"`, 30 s timeout
- [ ] Chat endpoint: portfolio context and the last 20 messages, auto-execution (watchlist changes, then trades), action results stored
- [ ] Chat history endpoint
- [ ] Deterministic `LLM_MOCK=true` mode matching the PLAN.md table
- [ ] Clean 502/503/504 behaviour; nothing executed or stored on failure

**Frontend (PLAN.md §10), in a modern fintech style:**
- [ ] Header: live total value, cash, connection status dot, reset with confirmation
- [ ] Watchlist: live prices with flash animations, daily change %, SVG sparklines, add and remove
- [ ] Main chart for the selected ticker, from the shared ring buffer
- [ ] Portfolio heatmap (treemap) sized by weight, colored by P&L
- [ ] P&L chart on a true time scale, ending in the live total
- [ ] Positions table
- [ ] Trade bar (ticker, quantity, buy, sell)
- [ ] AI chat panel: history, loading state, inline action confirmations and failures
- [ ] Loading, empty, disconnected and error states everywhere

**Packaging and testing (PLAN.md §11–12):**
- [ ] Multi-stage Dockerfile, docker-compose, start/stop scripts (macOS/Linux and Windows), named volume, 127.0.0.1 binding
- [ ] Full backend unit coverage of PLAN.md §12 scenarios
- [ ] Frontend unit tests (React Testing Library)
- [ ] Playwright E2E suite covering every PLAN.md §12 scenario, with `LLM_MOCK=true`

### Out of Scope

- Cloud deployment and Terraform for App Runner — stretch goal in PLAN.md, not chosen; would also need access control
- Authentication and multi-user — PLAN.md says single user, no login; the schema keeps `user_id` for the future
- Limit orders, order book, fees, realized P&L — PLAN.md: market orders only, unrealized P&L only
- Token-by-token chat streaming — PLAN.md: a complete JSON response plus a loading indicator is enough
- Server-side price history endpoint — PLAN.md: the frontend ring buffer is the only history
- WebSockets — PLAN.md picks SSE

## Context

- **Brownfield.** The market data component is complete and well tested; see `planning/MARKET_DATA_SUMMARY.md` and `.planning/codebase/`. `sync_priced_tickers()` and the dependency helpers in `main.py` are ready for the new routes but not yet used.
- **Course capstone origin.** It's built by orchestrated coding agents, and `planning/PLAN.md` is the shared contract. It's also intended as a public portfolio piece.
- **Wow factors for someone who clones it:** (1) the AI executes trades live, (2) the interface feels live and streaming (flashes, filling sparklines, a ticking total), (3) the codebase is clean, well tested and documented.
- **Known gaps between the existing code and PLAN.md** are listed in `.planning/codebase/CONCERNS.md`, including the four fixes above and the missing error format and API-boundary ticker validation.

## Constraints

- **Tech stack:** FastAPI + uv (Python 3.12), SQLite, Next.js static export with TypeScript, Tailwind, Recharts, EventSource SSE, LiteLLM ≥ v1.101.0 → `gpt-6-luna` — fixed by PLAN.md
- **Deployment:** single container, single port (8000), single uvicorn worker — the price cache lives in process memory
- **Security:** always publish on `127.0.0.1` — there's no login, and anyone reaching the port can spend OpenAI credit
- **Contract:** API shapes, status codes, trade rules, snapshot rules and the mock-LLM table follow PLAN.md exactly — they are the shared contract between agents and the E2E tests
- **Without an OpenAI key:** the app runs fully apart from chat, which returns a clear 503

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Build all of PLAN.md | The user wants the full spec delivered | — Pending |
| "Modern fintech" look overrides PLAN.md's "Bloomberg terminal" wording | User choice: a Robinhood/TradingView feel (spacious, rounded panels, smooth animation, glow accents) while keeping every PLAN.md panel and the color scheme | — Pending |
| "Production ready" = robust error handling + full test coverage | User choice; packaging is built as in PLAN.md, cloud deploy excluded | — Pending |
| Fix the four existing-code concerns as part of this project | User choice; small and best done before routes build on them | — Pending |
| Flash on the displayed (rounded) price, never on first paint or reconnect | Raw-price changes can be invisible; deviates from PLAN.md §10 (MKT-02) | — Pending |
| Skip the snapshot and return a null total when a held ticker has no price | PLAN.md is silent; avoids recording wrong values (SNAP-02) | — Pending |
| Green Buy / red Sell; purple for other submit buttons | Trading convention; deviates from PLAN.md's purple submit buttons (PFUI-04) | — Pending |
| AI guard rails: ≤10 trades and ≤10 watchlist changes per reply, one chat at a time | Not in PLAN.md; limits runaway or hallucinated actions (CHAT-08, CHAT-09) | — Pending |
| Fill at the cached price rounded to cents | PLAN.md is silent; matches what the screen shows (PORT-05) | — Pending |
| Pin LiteLLM to an exact version, install with a frozen lockfile | Research reports a malicious release (1.107.0) inside PLAN.md's `>=1.101.0` range; unverified, but pinning is safe either way | — Pending |
| v1 extras: "AI did this" glow, gradients + glow; other research extras deferred to v2 | User choice | — Pending |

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
*Last updated: 2026-12-15 after requirements definition*
