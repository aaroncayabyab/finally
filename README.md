# FinAlly — the Finance Ally

An AI-powered trading workstation that streams live market data, lets you trade a simulated $10,000 portfolio, and includes an LLM chat assistant that can analyze your positions and execute trades for you. Think of it as a Bloomberg-style terminal with an AI copilot.

FinAlly is the capstone project for an agentic AI coding course. It is built entirely by coding agents that coordinate through the shared specification in [`planning/PLAN.md`](planning/PLAN.md).

![FinAlly dashboard: watchlist with sparklines, live price chart, portfolio heatmap, P&L chart, positions table and the AI assistant](docs/images/dashboard.png)

## Two builds, two branches

`main` holds only the specification: [`planning/PLAN.md`](planning/PLAN.md) and the market data component that both builds share. The finished application was built twice from that spec, with two different agentic workflows. Each one lives on its own branch:

| Branch | How it was built | What to look at |
|---|---|---|
| [`gsd`](../../tree/gsd) | **GSD (Git, Ship, Done)**: a phase-by-phase workflow of plan, execute and verify, with every step committed to git | The `.planning/` folder: roadmap, per-phase plans and summaries, UAT and the retrospective |
| [`agent-teams`](../../tree/agent-teams) | **Claude Code agent teams**: a lead agent coordinating teammates that build the backend, frontend and tests in parallel | The application itself, delivered as one team build |

To run either one, check out its branch and start the app. Both need [Docker](https://www.docker.com/).

```bash
git clone https://github.com/aaroncayabyab/finally.git
cd finally
```

**GSD version**

```bash
git checkout gsd
./scripts/start_mac.sh
```

**Agent-teams version**

```bash
git checkout agent-teams
./scripts/start_mac.sh
```

On Windows, run `powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1` instead of `./scripts/start_mac.sh`. Then open <http://localhost:8000>.

On first run the script copies `.env.example` to `.env`. Add your `OPENAI_API_KEY` there to enable the AI assistant; everything else works without it. To try the chat without a key, set `LLM_MOCK=true`.

**Switching branches:** both builds use the same image name (`finally`) and the same `finally-data` volume. Stop the running app first, then add `--build` (`-Build` on Windows) so the image is rebuilt from the branch you just checked out:

```bash
./scripts/stop_mac.sh
git checkout agent-teams
./scripts/start_mac.sh --build
```

Your portfolio, watchlist and chat history live in the volume, so they carry over between the two builds. Use the **Reset** button in the app for a clean start.

## Screenshots

The dashboard at the top of this page shows the app after a few trades and two chat requests. Prices are from the built-in simulator, and the assistant ran in mock mode (`LLM_MOCK=true`).

With the assistant hidden and NVDA selected, the main chart widens to show every price received since the page loaded:

![FinAlly with NVDA selected and the assistant hidden](docs/images/chart.png)

Screenshots taken from the `agent-teams` branch.

## Features

- **Live prices** for a watchlist, streamed over Server-Sent Events, with green/red flash animations and sparklines
- **Simulated trading**: market orders with instant fills, fractional shares and no fees
- **Portfolio views**: a P&L treemap heatmap, a portfolio value chart and a positions table
- **AI assistant**: ask about your portfolio in plain language, and it can buy, sell and edit your watchlist for you
- **No setup**: no login, no database server; one Docker container on one port

## Quick start

These commands run from a checkout of the `gsd` or `agent-teams` branch (see [Two builds, two branches](#two-builds-two-branches)). `main` has no application code to run. Requires [Docker](https://www.docker.com/).

```bash
# macOS / Linux
./scripts/start_mac.sh

# Windows (PowerShell)
./scripts/start_windows.ps1
```

On first run the script copies `.env.example` to `.env`. Add your OpenAI API key there to enable chat, then open <http://localhost:8000>.

To stop the app (your data is kept):

```bash
./scripts/stop_mac.sh        # or ./scripts/stop_windows.ps1
```

Or run the container directly:

```bash
docker build -t finally .
docker run -v finally-data:/app/db -p 127.0.0.1:8000:8000 --env-file .env finally
```

> The app has no login. Keep the port bound to `127.0.0.1` so only your machine can reach it.

## Configuration

Set these in `.env` in the project root:

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | For chat | Everything except the AI assistant works without it |
| `MASSIVE_API_KEY` | No | Use real market data from Massive (Polygon.io) instead of the built-in simulator. The free plan provides end-of-day data only |
| `LLM_MOCK` | No | Set to `true` for deterministic mock chat responses (used by E2E tests) |

## Architecture

```
Docker container (port 8000)
└── FastAPI (Python, uv)
    ├── /api/*          REST endpoints
    ├── /api/stream/*   SSE price stream
    └── /*              Static Next.js export
    + SQLite (finally-data volume)
    + Background market data task (simulator or Massive)
```

| Layer | Technology |
|---|---|
| Frontend | Next.js (TypeScript, static export), Tailwind CSS, Recharts |
| Backend | FastAPI, managed with `uv` |
| Database | SQLite, created and seeded automatically on startup |
| Market data | GBM price simulator by default, Massive REST API optionally |
| AI | LiteLLM → OpenAI with structured outputs |
| Real-time | Server-Sent Events |

## Project layout

```
finally/
├── frontend/     Next.js app
├── backend/      FastAPI uv project
├── planning/     Specification and agent docs (start with PLAN.md)
├── scripts/      Start/stop scripts for macOS, Linux and Windows
├── test/         Playwright E2E tests
├── db/           SQLite location when running the backend outside Docker
└── Dockerfile
```

## Testing

- **Backend:** pytest, inside `backend/`
- **Frontend:** component tests, inside `frontend/`
- **End to end:** Playwright tests in `test/`, run from the host against the app container with `LLM_MOCK=true` and the simulator

## Build order

1. Data foundation: database, simulator, price cache and SSE stream
2. API: portfolio, trade, watchlist and reset endpoints
3. Frontend: all panels except chat
4. Chat: backend and panel, mock mode first
5. Snapshot cleanup task
6. Packaging: Docker image, scripts and E2E tests

See [`planning/PLAN.md`](planning/PLAN.md) for the full specification.

## License

See [LICENSE](LICENSE).
