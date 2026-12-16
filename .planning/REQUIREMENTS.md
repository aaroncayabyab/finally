# Requirements: FinAlly — AI Trading Workstation

**Defined:** 2026-12-14
**Core Value:** Telling the AI "buy 10 NVDA" and watching the trade execute, the position appear and the portfolio visuals update instantly, on top of a live, streaming, polished interface.

**Source of truth:** `planning/PLAN.md` is the contract. These requirements restate it as testable items and record approved deviations, marked **[DEVIATION]**. Research is in `.planning/research/`.

## v1 Requirements

### Existing-Code Fixes

- [x] **FIX-01**: A fresh database seeds the watchlist in PLAN.md's order (AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX), not alphabetically
- [x] **FIX-02**: An invalid Massive API key (HTTP 401/403) is logged as an authentication or configuration error, separately from rate-limit and transient errors
- [x] **FIX-03**: The SSE stream doesn't copy the full price snapshot separately for each connected client on each tick
- [x] **FIX-04**: The production server (runtime dependencies only) starts and runs without the dev-only `rich` package installed

### Backend Foundation

- [x] **FOUND-01**: Every API error response has the body `{"detail": "<string>"}`, including validation errors (the overridden 422 handler) and unknown `/api/*` paths (JSON 404, never HTML)
- [x] **FOUND-02**: Every state-changing operation (trade, watchlist change, reset, snapshot) runs its read-check-write in one SQLite transaction started with `BEGIN IMMEDIATE`, so overlapping manual and AI trades can't both pass a cash or share check
- [x] **FOUND-03**: Database and LLM work never blocks the event loop: the SSE stream keeps ticking at ~500 ms while trades, chat calls and snapshots run
- [x] **FOUND-04**: The database path can be configured; in Docker it resolves to `/app/db/finally.db` inside the named volume, and route tests never touch the developer's real `db/finally.db`
- [x] **FOUND-05**: FastAPI serves the static Next.js export at `/` on the same origin as `/api/*`. API routes always take precedence, and the backend still starts (and tests run) when no frontend build is present
- [x] **FOUND-06**: A single service layer owns every write to cash, positions, trades, the watchlist, reset and snapshots, and re-syncs the priced-ticker set (watchlist ∪ positions) after each commit. Manual routes and the chat executor both go through it

### Portfolio & Trading

- [x] **PORT-01**: User can see their portfolio via `GET /api/portfolio`: cash, total value, unrealized P&L, and positions with quantity, average cost, current price, market value, unrealized P&L and P&L % (price-derived values `null` when no price is cached)
- [x] **PORT-02**: User can buy shares at the current cached price via `POST /api/portfolio/trade`; the response matches PLAN.md's shape
- [x] **PORT-03**: User can sell shares they hold; a position is deleted when its quantity reaches zero (within a small floating-point tolerance)
- [x] **PORT-04**: Buys update the weighted average cost; sells leave it unchanged
- [x] **PORT-05**: Trades fill at the cached price rounded to cents **[DEVIATION: PLAN.md is silent; approved]**
- [x] **PORT-06**: Trades are rejected with 400 for insufficient cash, insufficient shares or no cached price, and with 422 for a malformed ticker, an invalid side, a quantity ≤ 0 or one with more than 4 decimal places
- [x] **PORT-07**: User can reset the account via `POST /api/portfolio/reset`. In one transaction it clears positions, trades, snapshots and chat, and restores $10,000 cash and the default watchlist. It records one new snapshot and returns the portfolio shape
- [x] **PORT-08**: Trading a ticker that isn't on the watchlist keeps it priced while held; removing a held ticker from the watchlist doesn't stop its price updates

### Watchlist

- [x] **WATCH-01**: User can list watchlist tickers with latest price, previous price and reference price via `GET /api/watchlist`
- [x] **WATCH-02**: User can add a ticker via `POST /api/watchlist`. Tickers are normalized to uppercase and validated (1–5 letters, optional `.` class suffix). Adding one already present is a no-op. The response is the single entry
- [x] **WATCH-03**: A newly added ticker is priced immediately by the simulator, or at the next poll with Massive (`null` until then)
- [x] **WATCH-04**: User can remove a ticker via `DELETE /api/watchlist/{ticker}` (204); removing a ticker not on the watchlist returns 404

### Portfolio History & Snapshots

- [x] **SNAP-01**: A background task records a portfolio snapshot every 60 seconds, and one is recorded immediately after each trade
- [x] **SNAP-02**: If any held ticker has no cached price, no snapshot is recorded and `total_value` is `null` (the header shows "—") **[DEVIATION: PLAN.md is silent; approved]**
- [x] **SNAP-03**: User can fetch portfolio history via `GET /api/portfolio/history`: at most 500 snapshots, oldest first, evenly spaced by time across the full history, always including the first and the latest
- [x] **SNAP-04**: A cleanup task runs at startup and then hourly. It keeps every snapshot under 1 day old, one per 10 minutes for 1–7 days, one per hour for 7–30 days and one per day beyond that. It keeps the last snapshot in each UTC-aligned slot, always keeps the first and latest, deletes in one transaction, and changes nothing when run twice

### AI Chat (Backend)

- [ ] **CHAT-01**: User can send a message via `POST /api/chat` and get a complete JSON response (message plus executed actions) in PLAN.md's shape
- [ ] **CHAT-02**: The LLM call uses LiteLLM (pinned to an exact version ≥ 1.101.0, async) → OpenAI `gpt-6-luna`, with strict structured outputs (`message`, `trades`, `watchlist_changes`, all required), `reasoning_effort="low"`, a 30 s timeout and no retries
- [ ] **CHAT-03**: The prompt includes the system prompt from PLAN.md §9, the current portfolio context (cash, positions with P&L, watchlist with live prices, total value) and the last 20 messages, including past action results
- [ ] **CHAT-04**: Watchlist changes execute before trades. Trades execute in order and independently, through the same validation and service layer as manual trades. Each action gets its own result (executed/failed plus error)
- [ ] **CHAT-05**: The user message, the assistant message and every action result are stored in `chat_messages`; `GET /api/chat` returns the history oldest first
- [ ] **CHAT-06**: When the LLM call fails, times out or returns malformed output, nothing is executed or stored. The API returns 502 (failure or malformed output), 504 (timeout) or 503 (no `OPENAI_API_KEY` and not mock mode)
- [ ] **CHAT-07**: With `LLM_MOCK=true`, responses come deterministically from PLAN.md's keyword table (buy/sell/add/remove/other, first match, case-insensitive) and go through the same execution path
- [ ] **CHAT-08**: A single chat reply executes at most 10 trades and 10 watchlist changes; extra actions are reported as failed with a clear error **[DEVIATION: guard rail not in PLAN.md; approved]**
- [ ] **CHAT-09**: Only one chat request is processed at a time; a concurrent request waits or is rejected cleanly **[DEVIATION: not in PLAN.md; approved]**

### Frontend Foundation & Header

- [x] **UI-01**: The app is a Next.js (TypeScript) static export styled with Tailwind, in a dark modern-fintech theme (Robinhood/TradingView feel: rounded panels, generous spacing, smooth motion, gradient area fills, soft glow on selected and focused elements). It uses PLAN.md's colors (yellow `#ecad0a`, blue `#209dd7`, purple `#753991`) **[DEVIATION: "modern fintech" replaces PLAN.md's "Bloomberg terminal" wording; approved]**
- [x] **UI-02**: Every live number uses tabular figures and shared formatters, with explicit signs on changes, color always paired with a sign or arrow, and "—" for null values (never treated as 0 in sums)
- [x] **UI-03**: The app connects to `/api/stream/prices` with EventSource, keeps a ~600-point ring buffer per ticker shared by sparklines and the main chart, and updates only the components whose ticker changed
- [x] **UI-04**: The header shows the live total portfolio value, the cash balance and a connection dot (green connected, yellow reconnecting, red disconnected)
- [x] **UI-05**: When the stream is closed permanently (e.g. a non-200 response on reconnect), the app reconnects with backoff on its own, without a page reload
- [x] **UI-06**: User can reset the account from the header after confirming in a dialog; afterwards every panel shows the fresh state
- [x] **UI-07**: Every panel has deliberate loading, empty and error states, and the layout is desktop-first and usable on a tablet
- [x] **UI-08**: Total value, position values and unrealized P&L are calculated in the browser from the live stream plus `GET /api/portfolio`, which is refetched after each trade, chat action and reset
- [x] **UI-09**: Motion respects `prefers-reduced-motion`

### Market Panels

- [x] **MKT-01**: The watchlist panel shows each ticker's symbol, live price, daily change % (against the reference price) and an SVG sparkline that fills in from page load
- [x] **MKT-02**: A price cell flashes green (up) or red (down) for ~500 ms when the displayed, rounded price changes. It never flashes on first paint or on a reconnect snapshot, and it restarts reliably on consecutive ticks **[DEVIATION: PLAN.md compares raw prices; approved]**
- [x] **MKT-03**: User can add a ticker from the watchlist panel (with client-side format validation and inline server errors) and remove one
- [x] **MKT-04**: Clicking a watchlist ticker selects it, and the main chart shows its prices since page load on a time axis, with animation off and a "warming up" state while data is sparse; a ticker is selected by default

### Portfolio Panels

- [x] **PFUI-01**: The heatmap (Recharts treemap) shows one tile per position, sized by portfolio weight and colored by P&L (green profit, red loss, on a clamped diverging scale), with labels, a tooltip, a stable layout that doesn't reshuffle every tick, and an empty state
- [x] **PFUI-02**: The P&L chart plots total value over time on a true time scale from `GET /api/portfolio/history`, with the current live total as its last point, so its right edge matches the header; it refetches after changes and every 60 s
- [x] **PFUI-03**: The positions table shows ticker, quantity, average cost, current price, unrealized P&L and % change, updating live, with an empty state; clicking a row selects that ticker
- [x] **PFUI-04**: The trade bar has ticker and quantity fields plus green Buy and red Sell buttons (purple stays for other submit buttons). It validates on the client, disables while a trade is in flight, confirms success, and shows server errors inline **[DEVIATION: PLAN.md says purple submit buttons; approved]**

### AI Chat Panel

- [ ] **CHATUI-01**: The chat is a docked, collapsible sidebar with a message input and a scrolling conversation; history loads from `GET /api/chat` on page load and survives a refresh
- [ ] **CHATUI-02**: A loading indicator shows while waiting for the response, and Send is disabled while a request is pending
- [ ] **CHATUI-03**: Executed trades and watchlist changes appear inline as receipts (ticker, side, quantity, fill price, status), and failures appear inline with their reason
- [ ] **CHATUI-04**: When the chat call fails, the user's message is marked as failed with a Retry option; a 503 (no API key) shows a persistent, clear notice explaining that chat needs `OPENAI_API_KEY`
- [ ] **CHATUI-05**: After a chat action executes, the affected position row, heatmap tile or watchlist row glows briefly (~1.5 s) in the accent color ("AI did this")

### Packaging

- [ ] **PKG-01**: A multi-stage Dockerfile (Node 26 slim → Python 3.12 slim with uv) builds the frontend export and the backend into one image, serving everything on port 8000 with a single uvicorn worker; a `.dockerignore` keeps `.env`, `node_modules` and the local db out of the image
- [ ] **PKG-02**: The database persists in the named volume `finally-data` mounted at `/app/db`, surviving container stop, removal and rebuild
- [ ] **PKG-03**: `scripts/start_mac.sh` and `scripts/stop_mac.sh` (macOS/Linux) and `scripts/start_windows.ps1` and `scripts/stop_windows.ps1` (Windows) build if needed (or with `--build`), copy `.env.example` to `.env` if missing, run with the volume, the `127.0.0.1:8000` mapping and `--env-file .env`, print the URL, stop without removing the volume, and are idempotent
- [ ] **PKG-04**: `docker-compose.yml` uses the same volume (explicit `name: finally-data`), the `127.0.0.1` port mapping and the `.env` file
- [ ] **PKG-05**: `.env.example` is committed with `OPENAI_API_KEY`, `MASSIVE_API_KEY` and `LLM_MOCK`; without an OpenAI key, everything except chat works

### Testing

- [ ] **TEST-01**: Backend pytest covers PLAN.md §12: market data, trade execution and P&L (including selling more than held, insufficient cash and selling at a loss), concurrency of overlapping trades, snapshot cleanup tiers and idempotence, history downsampling, LLM parsing (valid and malformed), the chat execution flow, and every route's status codes and response shapes
- [ ] **TEST-02**: Frontend unit tests (Vitest + React Testing Library) cover component rendering with mock data, flash triggering rules, watchlist add/remove, portfolio calculations, and chat rendering, receipts and loading state
- [ ] **TEST-03**: A Playwright suite in `test/` runs from the host against the container (no volume, `LLM_MOCK=true`, simulator) and covers: fresh start, add/remove ticker, buy, sell, heatmap and P&L chart rendering, mocked chat with an inline trade and an inline failure plus history after refresh, reset, and SSE reconnection
- [ ] **TEST-04**: All test suites pass, and the backend lint is clean, before the milestone is complete

## v2 Requirements

Deferred extras from research (no new endpoints or schema changes needed). Not in the current roadmap.

### AI Showcase

- **AIX-01**: Suggested prompt chips in an empty chat
- **AIX-02**: Clicking a chat receipt selects that ticker on the main chart
- **AIX-03**: "Thinking… N s" elapsed timer during slow chat calls

### Visual Polish

- **VIS-01**: Dashed reference lines (session start price on the main chart, $10k on the P&L chart)
- **VIS-02**: Rolling-digit animation on the header total
- **VIS-03**: Status-dot tooltip with last tick time and ticker count

### Trading Workflow

- **FLOW-01**: Estimated cost or proceeds under the trade bar, with a soft warning
- **FLOW-02**: Weight % column, sortable positions table and a Close prefill action
- **FLOW-03**: ↑/↓ watchlist navigation and a focus-chat shortcut

## Out of Scope

| Feature | Reason |
|---------|--------|
| Cloud deployment / Terraform (App Runner) | Stretch goal in PLAN.md, not chosen; would need access control |
| Authentication and multiple users | PLAN.md: single user, no login (the schema keeps `user_id` for later) |
| Limit/stop orders, order book, fees, realized P&L | PLAN.md: market orders only, unrealized P&L only |
| Trade confirmation dialogs | PLAN.md deliberately auto-executes; confirmation would undercut the core value |
| Token-by-token chat streaming | PLAN.md: a complete JSON response plus a loading indicator |
| Price-history endpoint, timeframe selector, candlesticks | PLAN.md: the frontend ring buffer is the only price history |
| Optimistic trade updates | The server fills at its own price and may reject; wait for the response, then refetch |
| Global single-key trading hotkeys, Enter-to-submit in the trade bar | No confirmation, so a stray keypress would trade |
| Confetti, sounds, gamification | Reads as unserious; subtle, informational motion only |
| Light theme | PLAN.md specifies dark; doubles the design and test surface |
| Symbol search / autocomplete over all tickers | No symbol directory exists; the simulator accepts any valid symbol |
| Watchlist reordering, multiple watchlists, customizable layout | Needs schema changes, or fights the curated layout |
| WebSockets | PLAN.md picks SSE |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FIX-01 | Phase 1 | Complete |
| FIX-02 | Phase 1 | Complete |
| FIX-03 | Phase 1 | Complete |
| FIX-04 | Phase 1 | Complete |
| FOUND-01 | Phase 1 | Complete |
| FOUND-02 | Phase 1 | Complete |
| FOUND-03 | Phase 1 | Complete |
| FOUND-04 | Phase 1 | Complete |
| FOUND-05 | Phase 1 | Complete |
| FOUND-06 | Phase 1 | Complete |
| PORT-01 | Phase 1 | Complete |
| PORT-02 | Phase 1 | Complete |
| PORT-03 | Phase 1 | Complete |
| PORT-04 | Phase 1 | Complete |
| PORT-05 | Phase 1 | Complete |
| PORT-06 | Phase 1 | Complete |
| PORT-07 | Phase 1 | Complete |
| PORT-08 | Phase 1 | Complete |
| WATCH-01 | Phase 1 | Complete |
| WATCH-02 | Phase 1 | Complete |
| WATCH-03 | Phase 1 | Complete |
| WATCH-04 | Phase 1 | Complete |
| SNAP-01 | Phase 1 | Complete |
| SNAP-02 | Phase 1 | Complete |
| SNAP-03 | Phase 1 | Complete |
| SNAP-04 | Phase 1 | Complete |
| UI-01 | Phase 2 | Complete |
| UI-02 | Phase 2 | Complete |
| UI-03 | Phase 2 | Complete |
| UI-04 | Phase 2 | Complete |
| UI-05 | Phase 2 | Complete |
| UI-06 | Phase 2 | Complete |
| UI-07 | Phase 2 | Complete |
| UI-08 | Phase 2 | Complete |
| UI-09 | Phase 2 | Complete |
| MKT-01 | Phase 2 | Complete |
| MKT-02 | Phase 2 | Complete |
| MKT-03 | Phase 2 | Complete |
| MKT-04 | Phase 2 | Complete |
| PFUI-01 | Phase 2 | Complete |
| PFUI-02 | Phase 2 | Complete |
| PFUI-03 | Phase 2 | Complete |
| PFUI-04 | Phase 2 | Complete |
| CHAT-01 | Phase 3 | Pending |
| CHAT-02 | Phase 3 | Pending |
| CHAT-03 | Phase 3 | Gaps Found |
| CHAT-04 | Phase 3 | Gaps Found |
| CHAT-05 | Phase 3 | Gaps Found |
| CHAT-06 | Phase 3 | Gaps Found |
| CHAT-07 | Phase 3 | Gaps Found |
| CHAT-08 | Phase 3 | Gaps Found |
| CHAT-09 | Phase 3 | Gaps Found |
| CHATUI-01 | Phase 3 | Gaps Found |
| CHATUI-02 | Phase 3 | Gaps Found |
| CHATUI-03 | Phase 3 | Gaps Found |
| CHATUI-04 | Phase 3 | Gaps Found |
| CHATUI-05 | Phase 3 | Gaps Found |
| PKG-01 | Phase 4 | Pending |
| PKG-02 | Phase 4 | Pending |
| PKG-03 | Phase 4 | Pending |
| PKG-04 | Phase 4 | Pending |
| PKG-05 | Phase 4 | Pending |
| TEST-01 | Phase 4 | Pending |
| TEST-02 | Phase 4 | Pending |
| TEST-03 | Phase 4 | Pending |
| TEST-04 | Phase 4 | Pending |

**Coverage:**
- v1 requirements: 66 total
- Mapped to phases: 66
- Unmapped: 0 ✓

---
*Requirements defined: 2026-12-14*
*Last updated: 2026-12-14 after initial definition*
