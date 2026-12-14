# FinAlly — AI Trading Workstation

## Project Specification

## 1. Vision

FinAlly (Finance Ally) is a visually stunning AI-powered trading workstation that streams live market data, lets users trade a simulated portfolio, and integrates an LLM chat assistant that can analyze positions and execute trades on the user's behalf. It looks and feels like a modern Bloomberg terminal with an AI copilot.

This is the capstone project for an agentic AI coding course. It is built entirely by Coding Agents demonstrating how orchestrated AI agents can produce a production-quality full-stack application. Agents interact through files in `planning/`.

## 2. User Experience

### First Launch

The user runs a single Docker command (or a provided start script). A browser opens to `http://localhost:8000`. No login, no signup. They immediately see:

- A watchlist of 10 default tickers with live-updating prices in a grid
- $10,000 in virtual cash
- A dark, data-rich trading terminal aesthetic
- An AI chat panel ready to assist

### What the User Can Do

- **Watch prices stream** — prices flash green (uptick) or red (downtick) with subtle CSS animations that fade
- **View sparkline mini-charts** — price action beside each ticker in the watchlist, accumulated on the frontend from the SSE stream since page load (sparklines fill in progressively)
- **Click a ticker** to see a larger detailed chart in the main chart area
- **Buy and sell shares** — market orders only, instant fill at current price, no fees, no confirmation dialog
- **Monitor their portfolio** — a heatmap (treemap) showing positions sized by weight and colored by P&L, plus a P&L chart tracking total portfolio value over time
- **View a positions table** — ticker, quantity, average cost, current price, unrealized P&L, % change
- **Chat with the AI assistant** — ask about their portfolio, get analysis, and have the AI execute trades and manage the watchlist through natural language
- **Manage the watchlist** — add/remove tickers manually or via the AI chat
- **Reset the account** — a reset button returns the app to its initial state: $10,000 cash and the default watchlist

### Visual Design

- **Dark theme**: backgrounds around `#0d1117` or `#1a1a2e`, muted gray borders, no pure black
- **Price flash animations**: brief green/red background highlight on price change, fading over ~500ms via CSS transitions
- **Connection status indicator**: a small colored dot (green = connected, yellow = reconnecting, red = disconnected) visible in the header
- **Professional, data-dense layout**: inspired by Bloomberg/trading terminals — every pixel earns its place
- **Responsive but desktop-first**: optimized for wide screens, functional on tablet

### Color Scheme
- Accent Yellow: `#ecad0a`
- Blue Primary: `#209dd7`
- Purple Secondary: `#753991` (submit buttons)

## 3. Architecture Overview

### Single Container, Single Port

```
┌─────────────────────────────────────────────────┐
│  Docker Container (port 8000)                   │
│                                                 │
│  FastAPI (Python/uv)                            │
│  ├── /api/*          REST endpoints             │
│  ├── /api/stream/*   SSE streaming              │
│  └── /*              Static file serving         │
│                      (Next.js export)            │
│                                                 │
│  SQLite database (named volume: finally-data)   │
│  Background task: market data polling/sim        │
└─────────────────────────────────────────────────┘
```

- **Frontend**: Next.js with TypeScript, built as a static export (`output: 'export'`), served by FastAPI as static files
- **Backend**: FastAPI (Python), managed as a `uv` project
- **Database**: SQLite, single file, `finally.db`, stored in a named Docker volume for persistence
- **Real-time data**: Server-Sent Events (SSE) — simpler than WebSockets, one-way server→client push, works everywhere
- **AI integration**: LiteLLM → OpenAI, with structured outputs for trade execution
- **Market data**: Environment-variable driven — simulator by default, real data via Massive API if key provided

### Why These Choices

| Decision | Rationale |
|---|---|
| SSE over WebSockets | One-way push is all we need; simpler, no bidirectional complexity, universal browser support |
| Static Next.js export | Single origin, no CORS issues, one port, one container, simple deployment |
| SQLite over Postgres | No auth = no multi-user = no need for a database server; self-contained, zero config |
| Single Docker container | Students run one command; no service orchestration. `docker-compose.yml` is only a convenience wrapper |
| uv for Python | Fast, modern Python project management; reproducible lockfile; what students should learn |
| Market orders only | Eliminates order book, limit order logic, partial fills — dramatically simpler portfolio math |

---

## 4. Directory Structure

```
finally/
├── frontend/                 # Next.js TypeScript project (static export)
├── backend/                  # FastAPI uv project (Python)
│   └── app/                  # Application package
│       └── database/         # Schema definitions, seed data
├── planning/                 # Project-wide documentation for agents
│   ├── PLAN.md               # This document
│   └── ...                   # Additional agent reference docs
├── scripts/
│   ├── start_mac.sh          # Launch Docker container (macOS/Linux)
│   ├── stop_mac.sh           # Stop Docker container (macOS/Linux)
│   ├── start_windows.ps1     # Launch Docker container (Windows PowerShell)
│   └── stop_windows.ps1      # Stop Docker container (Windows PowerShell)
├── test/                     # Playwright E2E tests (run from the host)
├── db/                       # SQLite file location when running the backend without Docker
│   └── .gitkeep              # Directory exists in repo; finally.db is gitignored
├── Dockerfile                # Multi-stage build (Node → Python)
├── docker-compose.yml        # Optional convenience wrapper
├── .env                      # Environment variables (gitignored)
├── .env.example              # Committed template, copied to .env if .env is missing
└── .gitignore
```

### Key Boundaries

- **`frontend/`** is a self-contained Next.js project. It knows nothing about Python. It talks to the backend via `/api/*` endpoints and `/api/stream/*` SSE endpoints. Internal structure is up to the Frontend Engineer agent.
- **`backend/`** is a self-contained uv project with its own `pyproject.toml`. It owns all server logic including database initialization, schema, seed data, API routes, SSE streaming, market data, and LLM integration. Internal structure is up to the Backend/Market Data agents.
- **`backend/app/database/`** contains schema SQL definitions and seed logic. It is deliberately not named `backend/db/`: the Dockerfile copies `backend/` into `/app`, so that folder would land on `/app/db` and clash with the data volume mounted there.
- **`db/`** at the top level holds runtime data only, never code. It is used only when the backend runs outside Docker during development. In Docker, the database is at `/app/db/finally.db` in the `finally-data` named volume, and this folder is not used.
- **`planning/`** contains project-wide documentation, including this plan. All agents reference files here as the shared contract.
- **`test/`** contains Playwright E2E tests and their Node dependencies, run from the host against the app container. Unit tests live within `frontend/` and `backend/` respectively, following each framework's conventions.
- **`scripts/`** contains start/stop scripts that wrap Docker commands.

---

## 5. Environment Variables

```bash
# Required for AI chat: OpenAI API key (everything else works without it)
OPENAI_API_KEY=your-openai-api-key-here

# Optional: Massive (Polygon.io) API key for real market data (see section 6 for plan limits)
# If not set, the built-in market simulator is used (recommended for most users)
MASSIVE_API_KEY=

# Optional: Set to "true" for deterministic mock LLM responses (testing)
LLM_MOCK=false
```

### Behavior

- If `MASSIVE_API_KEY` is set and non-empty → backend uses Massive REST API for market data
- If `MASSIVE_API_KEY` is absent or empty → backend uses the built-in market simulator
- If `LLM_MOCK=true` → backend returns deterministic mock LLM responses (for E2E tests); no API key needed
- If `OPENAI_API_KEY` is absent and `LLM_MOCK` is not `true` → the app starts normally and everything except chat works; chat requests return a clear error
- `.env` lives in the project root and is passed to the container via docker `--env-file`. `.env.example` is committed with the variables above; the start scripts copy it to `.env` if `.env` does not exist

---

## 6. Market Data

### Two Implementations, One Interface

Both the simulator and the Massive client implement the same abstract interface. The backend selects which to use based on the environment variable. All downstream code (SSE streaming, price cache, frontend) is agnostic to the source.

### Which Tickers Are Priced

- Both sources price the **union of the watchlist and open positions**. Removing a held ticker from the watchlist does not stop its price updates.
- A ticker with no cached price cannot be traded.
- Tickers are normalized to uppercase and must be 1-5 letters, optionally followed by a `.` class suffix (e.g. `BRK.B`).

### Simulator (Default)

- Generates prices using geometric Brownian motion (GBM) with configurable drift and volatility per ticker
- Updates at ~500ms intervals
- Correlated moves across tickers (e.g., tech stocks move together)
- Occasional random "events" — sudden 2-5% moves on a ticker for drama
- Starts from realistic seed prices (e.g., AAPL ~$190, GOOGL ~$175, etc.)
- Any other valid ticker (e.g. `PYPL`, `ZZZZ`) is accepted and given a seed price derived deterministically from its symbol, so it is the same after every restart. It is priced immediately when added
- `reference_price` is the ticker's price at the start of the session
- Prices restart from their seeds when the backend restarts, while positions persist. Unrealized P&L can therefore jump after a restart; this is expected
- Runs as an in-process background task — no external dependencies

### Massive API (Optional)

- REST API polling (not WebSocket) — simpler, works on all tiers
- Polls for all priced tickers on a configurable interval
- **Plan limits**: per [Massive's pricing](https://massive.com/pricing), the free Basic plan (5 calls/min) offers end-of-day data only, and snapshots (many tickers in one call) start at the Starter plan with 15-minute delayed data. Prices will not move live on the free plan; use the simulator for that
- Free tier (5 calls/min): poll every 15 seconds
- Paid tiers: poll every 2-15 seconds depending on tier
- `reference_price` is the previous close
- A newly added ticker has no price until the next successful poll; until then its price is `null` and trades on it are rejected
- Parses REST response into the same format as the simulator

### Shared Price Cache

- A single background task (simulator or Massive poller) writes to an in-memory price cache
- The cache holds the latest price, previous price, reference price, and timestamp for each ticker
- Daily change % is `(price - reference_price) / reference_price * 100`
- The cache and background tasks live in process memory, so uvicorn must run with a **single worker**
- SSE streams read from this cache and push updates to connected clients
- This architecture supports future multi-user scenarios without changes to the data layer

### SSE Streaming

- Endpoint: `GET /api/stream/prices`
- Long-lived SSE connection; client uses native `EventSource` API
- Server pushes one event per tick (~500ms) containing **all** priced tickers
- The full current state is sent immediately on connect, in the same format, so reconnecting clients need no special handling
- `direction` is `"up"`, `"down"` or `"flat"`, comparing `price` with `previous_price`

```
data: {"prices": [{"ticker": "AAPL", "price": 192.50, "previous_price": 192.31, "reference_price": 190.00, "direction": "up", "timestamp": "2026-12-11T15:30:00.500Z"}]}
```

- Client handles reconnection automatically (EventSource has built-in retry)

---

## 7. Database

### SQLite Initialized at Startup

The backend checks for the SQLite database once, at startup, before any background task starts. If the file doesn't exist or tables are missing, it creates the schema and seeds default data. This means:

- No separate migration step
- No manual database setup
- A fresh Docker volume (or empty `db/` directory) gets a clean, seeded database automatically

### Schema

All tables include a `user_id` column defaulting to `"default"`. This is hardcoded for now (single-user) but enables future multi-user support without schema migration.

**users_profile** — User state (cash balance)
- `id` TEXT PRIMARY KEY (default: `"default"`)
- `cash_balance` REAL (default: `10000.0`)
- `created_at` TEXT (ISO timestamp)

**watchlist** — Tickers the user is watching
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `added_at` TEXT (ISO timestamp)
- PRIMARY KEY `(user_id, ticker)`

**positions** — Current holdings (one row per ticker per user)
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `quantity` REAL (fractional shares supported)
- `avg_cost` REAL
- `updated_at` TEXT (ISO timestamp)
- PRIMARY KEY `(user_id, ticker)`

**trades** — Trade history (append-only log)
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `user_id` TEXT (default: `"default"`)
- `ticker` TEXT
- `side` TEXT (`"buy"` or `"sell"`)
- `quantity` REAL (fractional shares supported)
- `price` REAL
- `executed_at` TEXT (ISO timestamp)

**portfolio_snapshots** — Portfolio value over time (for P&L chart). Recorded every 60 seconds by a background task, and immediately after each trade execution.
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `user_id` TEXT (default: `"default"`)
- `total_value` REAL
- `recorded_at` TEXT (ISO timestamp)

**chat_messages** — Conversation history with LLM
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `user_id` TEXT (default: `"default"`)
- `role` TEXT (`"user"` or `"assistant"`)
- `content` TEXT
- `actions` TEXT (JSON — result of each trade and watchlist change, including failures; null for user messages)
- `created_at` TEXT (ISO timestamp)

### Snapshot Cleanup

A background task inside the app (not a separate worker or cron job) thins out old rows in `portfolio_snapshots`. It runs at startup and then every hour.

| Snapshot age | Keep |
|---|---|
| Under 1 day | Every snapshot |
| 1 to 7 days | One per 10 minutes |
| 7 to 30 days | One per hour |
| Over 30 days | One per day |

- Keep the last snapshot in each time slot. Slots are aligned to UTC clock time, so repeated runs give the same result
- Always keep the very first and latest snapshots
- Snapshots taken after a trade get no special treatment: trades fill at the current price with no fees, so they don't change total value
- Removed rows are permanently deleted, in one transaction. The `trades` table is never thinned

### Default Seed Data

- One user profile: `id="default"`, `cash_balance=10000.0`
- Ten watchlist entries: AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX

---

## 8. API Endpoints

### Market Data
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/stream/prices` | SSE stream of live price updates |

### Portfolio
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/portfolio` | Current positions, cash balance, total value, unrealized P&L |
| POST | `/api/portfolio/trade` | Execute a trade: `{ticker, quantity, side}` |
| GET | `/api/portfolio/history` | Portfolio value snapshots over time (for P&L chart) |
| POST | `/api/portfolio/reset` | Restore the initial seeded state |

### Watchlist
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/watchlist` | Current watchlist tickers with latest prices |
| POST | `/api/watchlist` | Add a ticker: `{ticker}`. Adding one already present is a no-op |
| DELETE | `/api/watchlist/{ticker}` | Remove a ticker |

### Chat
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/chat` | Conversation history, oldest first (restores the chat after a page refresh) |
| POST | `/api/chat` | Send `{message}`, receive complete JSON response (message + executed actions) |

### System
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Health check (for Docker/deployment) |

### Response Shapes

All timestamps are ISO 8601 UTC strings. All successful responses are `200`, except `DELETE`, which returns `204` with no body. Prices, and values derived from them, are `null` when no price is cached yet.

`GET /api/portfolio`
```json
{
  "cash_balance": 8100.00,
  "total_value": 10025.00,
  "unrealized_pnl": 25.00,
  "positions": [
    {"ticker": "AAPL", "quantity": 10, "avg_cost": 190.00, "current_price": 192.50, "market_value": 1925.00, "unrealized_pnl": 25.00, "unrealized_pnl_percent": 1.32}
  ]
}
```

`POST /api/portfolio/trade`
```json
{"ticker": "AAPL", "side": "buy", "quantity": 10, "price": 190.00, "executed_at": "2026-12-11T15:30:00Z", "cash_balance": 8100.00}
```

`GET /api/portfolio/history`
```json
{"snapshots": [{"total_value": 10025.00, "recorded_at": "2026-12-11T15:30:00Z"}]}
```
Returns at most 500 snapshots, oldest first. If more are stored, it picks points evenly spaced **by time** (not by row count, since older rows are thinned out) across the full history, always including the first and latest. Periods when the app was not running have no points, so the result can be fewer than 500. This only affects the response; see Snapshot Cleanup in section 7 for what is deleted.

`POST /api/portfolio/reset` returns the same shape as `GET /api/portfolio`.

`GET /api/watchlist`
```json
{"tickers": [{"ticker": "AAPL", "price": 192.50, "previous_price": 192.31, "reference_price": 190.00}]}
```

`POST /api/watchlist` returns the single entry, in the same shape as an item of `tickers` above.

`POST /api/chat` (and each item of `{"messages": [...]}` from `GET /api/chat`)
```json
{
  "role": "assistant",
  "content": "Adding PYPL to your watchlist and buying 10 shares of AAPL.",
  "actions": {
    "watchlist_changes": [{"ticker": "PYPL", "action": "add", "status": "executed", "error": null}],
    "trades": [{"ticker": "AAPL", "side": "buy", "quantity": 10, "price": null, "status": "failed", "error": "Insufficient cash"}]
  },
  "created_at": "2026-12-11T15:30:00Z"
}
```

`GET /api/health`
```json
{"status": "ok"}
```

### Errors

Every error uses one format, `{"detail": "Human-readable message"}`. FastAPI's default validation errors return a list in `detail`, so override that handler to return a string.

| Status | When |
|---|---|
| 400 | Trade rejected: insufficient cash, insufficient shares, or no cached price |
| 404 | Deleting a ticker that is not on the watchlist |
| 422 | Malformed input: bad ticker format, invalid side, or invalid quantity |
| 502 | The LLM call failed or returned malformed output |
| 503 | Chat requested without `OPENAI_API_KEY` |
| 504 | The LLM call timed out |

### Trade Rules

These apply equally to manual and AI trades.

- Quantity must be greater than 0, with at most 4 decimal places
- Buys update the weighted average cost; sells leave it unchanged
- A position is deleted when its quantity reaches zero, using a small tolerance for floating-point error
- The cash/share check, cash update, position update and trade insert happen in **one database transaction**, since manual and AI trades can overlap
- Only unrealized P&L is reported. Realized P&L is out of scope; its effect is visible in cash and total value

### Reset Rules

- Reset clears positions, trades, snapshots and chat history, then restores $10,000 cash and the default watchlist, in one transaction. It records one new snapshot so the P&L chart has a starting point
- It works the same with the simulator and Massive, since the portfolio is simulated either way
- Market data is not affected: prices keep updating from the current source

---

## 9. LLM Integration

When writing code to make calls to LLMs, use LiteLLM via OpenAI to the `gpt-6-luna` model. Structured Outputs should be used to interpret the results.

- Require LiteLLM `v1.101.0` or later (see its [GPT-6 notes](https://docs.litellm.ai/blog/gpt_6_sol_luna))
- Set `reasoning_effort="low"` explicitly; the model's default is medium, which is slower
- Set a 30 second timeout

There is an OPENAI_API_KEY in the .env file in the project root.

### How It Works

When the user sends a chat message, the backend:

1. Loads the user's current portfolio context (cash, positions with P&L, watchlist with live prices, total portfolio value)
2. Loads the last 20 messages from the `chat_messages` table, including the results of past actions
3. Constructs a prompt with a system message, portfolio context, conversation history, and the user's new message
4. Calls the LLM via LiteLLM → OpenAI, requesting structured output
5. Parses the complete structured JSON response
6. Auto-executes watchlist changes, then trades
7. Stores the user message, the assistant message and the result of every action in `chat_messages`
8. Returns the complete JSON response to the frontend (no token-by-token streaming — loading indicator is sufficient)

If the call fails, times out or returns malformed output, nothing is executed or stored, and the API returns an error (see section 8).

### Structured Output Schema

The LLM is instructed to respond with JSON matching this schema:

```json
{
  "message": "Your conversational response to the user",
  "trades": [
    {"ticker": "AAPL", "side": "buy", "quantity": 10}
  ],
  "watchlist_changes": [
    {"ticker": "PYPL", "action": "add"}
  ]
}
```

- `message` (required): The conversational text shown to the user
- `trades` (required, may be empty): Array of trades to auto-execute. Each trade goes through the same validation as manual trades (sufficient cash for buys, sufficient shares for sells)
- `watchlist_changes` (required, may be empty): Array of watchlist modifications

The arrays are required because OpenAI's strict structured outputs need every field to be present.

### Auto-Execution

Trades specified by the LLM execute automatically — no confirmation dialog. This is a deliberate design choice:
- It's a simulated environment with fake money, so the stakes are zero
- It creates an impressive, fluid demo experience
- It demonstrates agentic AI capabilities — the core theme of the course

Execution rules:
- Watchlist changes run before trades, so "add PYPL and buy 5" works in one message
- Trades run in order and independently: if one fails, the others still stand, and each gets its own result
- There is no second LLM call. `message` is written before execution, so failures (e.g., insufficient cash) are reported in `actions` and shown inline by the UI. The LLM sees them in the conversation history on the next turn

### System Prompt Guidance

The LLM should be prompted as "FinAlly, an AI trading assistant" with instructions to:
- Analyze portfolio composition, risk concentration, and P&L
- Suggest trades with reasoning
- Execute trades when the user asks or agrees
- Manage the watchlist proactively
- Add a ticker to the watchlist in the same response when trading one that is neither watched nor held
- Describe trades as being submitted, not completed, since they execute after the message is written
- Be concise and data-driven in responses
- Always respond with valid structured JSON

### LLM Mock Mode

When `LLM_MOCK=true`, the backend returns deterministic mock responses instead of calling OpenAI. This enables:
- Fast, free, reproducible E2E tests
- Development without an API key
- CI/CD pipelines

The mock picks the first matching row, case-insensitively, based on the user's message. Its output goes through the same execution path as a real response.

| Message contains | `message` | Action |
|---|---|---|
| `buy` | `Buying 1 share of AAPL.` | Buy 1 AAPL |
| `sell` | `Selling 1 share of AAPL.` | Sell 1 AAPL (fails if none are held, which tests inline errors) |
| `add` | `Adding PYPL to your watchlist.` | Add PYPL |
| `remove` | `Removing PYPL from your watchlist.` | Remove PYPL |
| anything else | `This is a mock response.` | None |

---

## 10. Frontend Design

### Layout

The frontend is a single-page application with a dense, terminal-inspired layout. The specific component architecture and layout system is up to the Frontend Engineer, but the UI should include these elements:

- **Watchlist panel** — grid/table of watched tickers with: ticker symbol, current price (flashing green/red on change), daily change %, and a sparkline mini-chart (accumulated from SSE since page load)
- **Main chart area** — larger chart for the currently selected ticker, with at minimum price over time. Clicking a ticker in the watchlist selects it here and shows the prices received since page load.
- **Portfolio heatmap** — treemap visualization where each rectangle is a position, sized by portfolio weight, colored by P&L (green = profit, red = loss)
- **P&L chart** — line chart showing total portfolio value over time, using data from `portfolio_snapshots`. The x-axis is a true time scale, as points are not always equally far apart
- **Positions table** — tabular view of all positions: ticker, quantity, avg cost, current price, unrealized P&L, % change
- **Trade bar** — simple input area: ticker field, quantity field, buy button, sell button. Market orders, instant fill.
- **AI chat panel** — docked/collapsible sidebar. Message input, scrolling conversation history, loading indicator while waiting for LLM response. Trade executions and watchlist changes shown inline as confirmations, and failures shown inline with their reason. History is loaded from `GET /api/chat` on page load.
- **Header** — portfolio total value (updating live), connection status indicator, cash balance, and a reset button. Reset asks for confirmation, as it erases all data

### Technical Notes

- Use `EventSource` for SSE connection to `/api/stream/prices`
- Use Recharts for the main chart, P&L chart and treemap. Draw sparklines as plain SVG paths
- Keep a ring buffer of recent prices for every ticker (about 600 points, or 5 minutes), shared by the sparklines and main chart. There is no price history endpoint
- Calculate total value, position values and unrealized P&L in the browser from the live price stream, using cash and positions from `GET /api/portfolio`. Refetch that endpoint after each trade, chat action or reset
- The P&L chart loads its history from `GET /api/portfolio/history`, then adds the current live total as its last point, so its right-hand edge always matches the header
- Price flash effect: when a ticker's price differs from the last one received (not on every event), briefly apply a CSS class with background color transition, then remove it
- All API calls go to the same origin (`/api/*`) — no CORS configuration needed
- Tailwind CSS for styling with a custom dark theme

---

## 11. Docker & Deployment

### Multi-Stage Dockerfile

```
Stage 1: Node 26 slim (current LTS)
  - Copy frontend/
  - npm ci && npm run build (produces static export)

Stage 2: Python 3.12 slim
  - Install uv
  - Copy backend/ into /app
  - uv sync (install Python dependencies from lockfile)
  - Copy frontend build output into a static/ directory
  - Create an empty /app/db directory for the database
  - Expose port 8000
  - CMD: uvicorn serving FastAPI app on 0.0.0.0, with a single worker
```

FastAPI serves the static frontend files and all API routes on port 8000.

### Database Persistence

The SQLite database persists in a named Docker volume, `finally-data`, mounted at `/app/db`, where the backend writes `finally.db`:

```bash
docker run -v finally-data:/app/db -p 127.0.0.1:8000:8000 --env-file .env finally
```

Docker creates the volume on first run. The data survives stopping, removing and rebuilding the container, and is deleted only by removing the volume.

### Network Exposure

The app has no login, so anyone who can reach the port can trade and spend OpenAI credit. Always publish on `127.0.0.1`, as above, so it is reachable only from the host machine.

### Docker Compose

`docker-compose.yml` is an optional alternative to the start scripts. It must use the same volume, `127.0.0.1` port mapping and `.env` file. Set `name: finally-data` explicitly on the volume; otherwise Compose prefixes it with the project name and creates a second, separate database.

### Start/Stop Scripts

**`scripts/start_mac.sh`** (macOS/Linux):
- Copies `.env.example` to `.env` if `.env` does not exist, and tells the user to add their API key
- Builds the Docker image if not already built (or if `--build` flag passed)
- Runs the container with the named volume, port mapping, and `.env` file
- Prints the URL to access the app
- Optionally opens the browser

**`scripts/stop_mac.sh`** (macOS/Linux):
- Stops and removes the running container
- Does NOT remove the `finally-data` volume (data persists)

**`scripts/start_windows.ps1`** / **`scripts/stop_windows.ps1`**: PowerShell equivalents for Windows.

All scripts should be idempotent — safe to run multiple times.

### Optional Cloud Deployment

The container is designed to deploy to AWS App Runner, Render, or any container platform. A Terraform configuration for App Runner may be provided in a `deploy/` directory as a stretch goal, but is not part of the core build. Access control must be added before any cloud deployment.

---

## 12. Testing Strategy

### Unit Tests (within `frontend/` and `backend/`)

**Backend (pytest)**:
- Market data: simulator generates valid prices, GBM math is correct, Massive API response parsing works, both implementations conform to the abstract interface
- Portfolio: trade execution logic, P&L calculations, edge cases (selling more than owned, buying with insufficient cash, selling at a loss)
- Snapshots: cleanup keeps the right rows for each age tier, always keeps the first and latest, and changes nothing when run twice; history returns at most 500 points spaced by time, including the first and latest
- LLM: structured output parsing handles all valid schemas, graceful handling of malformed responses, trade validation within chat flow
- API routes: correct status codes, response shapes, error handling

**Frontend (React Testing Library or similar)**:
- Component rendering with mock data
- Price flash animation triggers correctly on price changes
- Watchlist CRUD operations
- Portfolio display calculations
- Chat message rendering and loading state

### E2E Tests (in `test/`)

**Infrastructure**: Playwright runs from the host against the running app container. Its dependencies live in `test/`, which keeps them out of the production image. The container under test runs with no volume, so its database is discarded with the container: tests start fresh and never touch the user's data.

**Environment**: Tests run with `LLM_MOCK=true` and the simulator by default for speed and determinism.

**Key Scenarios**:
- Fresh start: default watchlist appears, $10k balance shown, prices are streaming
- Add and remove a ticker from the watchlist
- Buy shares: cash decreases, position appears, portfolio updates
- Sell shares: cash increases, position updates or disappears
- Portfolio visualization: heatmap renders with correct colors, P&L chart has data points
- AI chat (mocked): send a message, receive a response, trade execution appears inline, failed trade shows its error, history survives a page refresh
- Reset: after trading, the reset button restores $10k and the default watchlist
- SSE resilience: disconnect and verify reconnection

---

## 13. Suggested Build Order

This is a suggestion, not a requirement. Each milestone can be run and checked by itself before starting the next.

1. **Data foundation**: database, simulator, price cache and SSE stream, with the Massive client behind the same interface
2. **API**: portfolio, trade, watchlist and reset endpoints, with unit tests
3. **Frontend**: all panels except chat, against the live API
4. **Chat**: backend and panel, with mock mode first and the real model second
5. **Snapshot cleanup**: the background task that thins out old portfolio history
6. **Packaging**: Docker image, start/stop scripts and E2E tests
