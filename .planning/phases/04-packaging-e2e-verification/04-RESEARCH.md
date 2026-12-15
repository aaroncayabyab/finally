# Phase 4: Packaging & E2E Verification - Research

**Researched:** 2026-12-15
**Domain:** Docker multi-stage packaging (Node 26 → Python 3.12 + uv), start/stop scripts (bash + PowerShell), Docker Compose, uvicorn graceful shutdown with SSE, Playwright E2E against a container, unit-test completeness audit
**Confidence:** HIGH for the Docker/uvicorn/SSE mechanics (reproduced locally this session); MEDIUM for Playwright harness and PowerShell details; LOW only where flagged `[ASSUMED]`

## Summary

Most of the packaging work is configuration. The repo already has what the container needs: `FINALLY_DB_PATH` and `FINALLY_STATIC_DIR` overrides, a `/app/db` and `/app/static` fallback, a committed `uv.lock` and `package-lock.json` (with Linux native binaries for SWC, Tailwind oxide and lightningcss), `geist` fonts bundled locally (no Google Fonts fetch during the build), and a committed `.env.example` with the three PLAN.md variables. Base images `node:26-slim` (Node 26.15.0), `python:3.12-slim` (3.12.16) and `ghcr.io/astral-sh/uv` 0.13.15 are already in the local Docker cache. The backend (321 tests) and frontend (393 tests) suites pass today, and ruff is clean.

The real engineering risk is **shutdown**. I reproduced the STATE.md blocker in two ways. With an SSE client connected, uvicorn 0.57.0 waits forever for connections on SIGTERM (bare process: still running after 12 s). In the stale `finally:latest` container, `docker stop -t 20` took 20.2 s and ended in SIGKILL (exit 137), and lifespan shutdown never ran. This daemon's default stop timeout is about **3 s** (measured), not 10 s, so `--timeout-graceful-shutdown 5` alone would never fire before the SIGKILL. The fix has two layers. (1) An app-level shutdown flag, set by chaining uvicorn's SIGTERM/SIGINT handler during lifespan startup, so open SSE generators end at once. A scratch FastAPI app exited cleanly in **0.26 s** with no traceback. (2) `--timeout-graceful-shutdown 5` as a safety net, plus an explicit `--stop-timeout 10` / `stop_grace_period: 10s` / `docker stop -t 10` so the budget is deterministic on every machine.

For E2E, I spiked Chromium (Playwright 1.66.0-alpha, chromium-1259) against a real SSE server. **`context.setOffline(true)` does NOT drop an open EventSource**: events kept arriving, readyState stayed OPEN and no error fired. Killing the server does drop it: readyState goes to CONNECTING (0), errors repeat, and it reopens when the server returns. `page.route` does intercept EventSource requests: `route.fulfill` with a finite SSE body ends the stream, and `route.continue()` then streams the real server. Use a route-controlled drop as the deterministic test, and `docker restart` of the E2E-owned container as the real-drop test.

**Primary recommendation:** Build the image with the uv-documented two-step `uv sync --locked` pattern and explicit `FINALLY_DB_PATH`/`FINALLY_STATIC_DIR`. Fix SSE shutdown in the app *before* writing the stop scripts. Run Playwright against throwaway containers that globalSetup owns (`finally-e2e` on `127.0.0.1:8001`, no volume, `LLM_MOCK=true`), never against the user's `finally` container or `finally-data` volume.

<user_constraints>
## User Constraints (from CONTEXT.md)

No CONTEXT.md exists for this phase: the user chose to continue without `/gsd-discuss-phase`. The binding constraints are PLAN.md §11-12, REQUIREMENTS.md (PKG-01..05, TEST-01..04), the ROADMAP Phase 4 success criteria and notes, and `.claude/CLAUDE.md` (see Project Constraints below).

### Locked Decisions (from ROADMAP Phase 4 notes and PLAN.md, treated as locked)
- Multi-stage Dockerfile: Node 26 slim → Python 3.12 slim with uv; single uvicorn worker on port 8000 (PLAN.md §11, PKG-01)
- Named volume `finally-data` mounted at `/app/db`; compose sets `name: finally-data` explicitly (PLAN.md §11, PKG-02, PKG-04)
- Always publish on `127.0.0.1` (PLAN.md §11 "Network Exposure")
- Start scripts copy `.env.example` → `.env` if missing, build if needed or with `--build`, run with the volume, port mapping and `--env-file .env`, print the URL, and are idempotent. Stop scripts never remove the volume (PKG-03)
- Playwright in `test/` runs from the host against a container with no volume, `LLM_MOCK=true` and the simulator (PLAN.md §12, TEST-03)
- Playwright: `workers: 1`, reset in `beforeEach`, relational assertions, never `networkidle` (ROADMAP notes)
- Spike an SSE disconnect that really drops the stream in Chromium (done in this research; see Pattern 6)
- Confirm `node:26-slim` availability and that uvicorn does not buffer SSE inside the container (done; see Environment Availability)

### Claude's Discretion
- Container user (root vs non-root), HEALTHCHECK, image labels, stale-image warning, E2E port numbers and container names, test-harness layout (globalSetup vs webServer), how the persistence and script tests are automated

### Deferred Ideas (OUT OF SCOPE)
- Cloud deployment / Terraform (REQUIREMENTS "Out of Scope")
- CI workflow for E2E (not required by PLAN.md; optional)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PKG-01 | Multi-stage Dockerfile (Node 26 slim → Python 3.12 slim + uv), port 8000, single worker; `.dockerignore` keeps `.env`, `node_modules`, local db out | Pattern 1 (Dockerfile), Pattern 2 (`.dockerignore`), Pitfalls 3-5, image audit command |
| PKG-02 | DB persists in `finally-data` at `/app/db` across stop, removal and rebuild | Pattern 1 (`FINALLY_DB_PATH`, no `VOLUME` instruction), Pattern 8 (persistence spec with a throwaway volume), Existing Runtime State |
| PKG-03 | start/stop scripts (mac/linux + Windows): build if needed or `--build`, `.env` copy, volume, `127.0.0.1:8000`, `--env-file .env`, print URL, keep volume, idempotent | Pattern 4 (bash), Pattern 5 (PowerShell), Pitfalls 1, 6, 7, 8 |
| PKG-04 | `docker-compose.yml`: same volume (`name: finally-data`), `127.0.0.1` mapping, `.env` | Pattern 4b (validated with `docker compose config`) |
| PKG-05 | `.env.example` committed with `OPENAI_API_KEY`, `MASSIVE_API_KEY`, `LLM_MOCK`; without an OpenAI key everything but chat works | Already committed (verified); Pattern 7 no-key container spec; Phase 3 assumption P3-4 |
| TEST-01 | Backend pytest covers PLAN.md §12 | TEST-01 audit matrix: all non-chat bullets covered; chat/LLM bullets are Phase 3's; new shutdown tests added in Phase 4 |
| TEST-02 | Frontend Vitest + RTL covers §12 | TEST-02 audit matrix: all non-chat bullets covered; chat rendering is Phase 3's |
| TEST-03 | Playwright suite in `test/` covers the §12 scenarios | Patterns 6-8, Code Examples, spike results, Phase 3 assumptions |
| TEST-04 | All suites pass, backend lint clean | Verification Commands; baseline is green today (321 / 393 + 1 gated skip / ruff clean / tsc clean / eslint clean) |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Tech stack fixed: FastAPI + uv (Python 3.12), SQLite, Next.js static export (TypeScript, Tailwind, Recharts), EventSource SSE, LiteLLM ≥ 1.101.0 → `gpt-6-luna`
- Single container, single port 8000, **single uvicorn worker** (price cache in process memory). Never add workers
- Always publish on `127.0.0.1`: no login, and anyone who can reach the port can spend OpenAI credit
- API shapes, status codes, trade rules, snapshot rules and the mock-LLM table follow PLAN.md exactly. They are the contract the E2E tests assert
- Without an OpenAI key the app runs fully apart from chat, which returns a clear 503
- Python style: ruff (`E, F, W, I, UP, B`), line length 100, py312 target; module docstring with a path comment on line 1; `log = logging.getLogger(__name__)`; `%s` lazy log formatting; `# --- section ---` dividers; cross-reference PLAN.md sections in comments
- New HTTP/DB code: dependency injection for I/O; `connect()`/`transaction()` context managers; read `database.DB_PATH` at call time
- Background work runs as `asyncio.Task`; one process, one event loop
- Run `ruff check` and `ruff format` before committing (no CI lint)
- GSD workflow: edits happen through `/gsd-execute-phase` plans
- Orchestrator note for this phase: E2E runs with `LLM_MOCK=true`; never read `.env` or make live LLM calls in tests

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Frontend static export build | Build (Docker stage 1, Node) | — | `next build` with `output: "export"` produces `out/`; no Node at runtime |
| Python dependency install | Build (Docker stage 2, uv) | — | `uv sync --locked --no-dev` from `uv.lock`; `rich` (dev-only) stays out (FIX-04) |
| Serving `/`, `/api/*`, SSE | API / Backend (FastAPI in container) | — | `app.frontend("/")` already wired in `create_app`; API wins over static |
| Graceful shutdown of SSE streams | API / Backend (lifespan + stream route) | Runtime (uvicorn flag, Docker stop timeout) | Only the app can end its own endless generators; uvicorn's timeout is the backstop |
| Persistence | Database / Storage (SQLite in named volume) | Runtime (Docker volume) | `FINALLY_DB_PATH=/app/db/finally.db` on `finally-data` |
| Loopback-only exposure | Host scripts / compose | — | Publishing is a host concern (`-p 127.0.0.1:8000:8000`); the app binds `0.0.0.0` inside the container |
| Secrets (`OPENAI_API_KEY`) | Host (`.env`, `--env-file`) | Build (`.dockerignore`) | Never baked into layers |
| E2E orchestration | Host (Playwright globalSetup/teardown + docker CLI) | Browser (Chromium) | Tests own throwaway containers; the browser exercises the real UI |
| SSE drop simulation | Browser network layer (`page.route`) | Host (`docker restart`) | `setOffline` cannot drop an open EventSource (spiked) |

## Standard Stack

### Core
| Component | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `node:26-slim` | Node 26.15.0 (image created 2026-12-09) | Frontend build stage | PLAN.md §11; Vitest 5/jsdom need Node ≥22.12 `[VERIFIED: docker image inspect node:26-slim → NODE_VERSION=26.15.0]` |
| `python:3.12-slim` | 3.12.16, Debian trixie | Runtime stage | PLAN.md §11 `[VERIFIED: docker image inspect python:3.12-slim → PYTHON_VERSION=3.12.16]` |
| `ghcr.io/astral-sh/uv` | **0.13.15** (pin this tag; it is currently `:latest` locally) | Copies `/uv` `/uvx` into the runtime stage | uv Docker guide `[VERIFIED: docker image inspect ghcr.io/astral-sh/uv:latest → org.opencontainers.image.version 0.13.15]` `[CITED: github.com/astral-sh/uv docs/guides/integration/docker.md]` |
| uvicorn | 0.57.0 (locked) | ASGI server, `--timeout-graceful-shutdown` | Already locked `[VERIFIED: backend/.venv uvicorn-0.57.0.dist-info]` |
| `@playwright/test` | **1.66.0** (published 2026-12-10, `engines.node >=20`, depends on `playwright@1.66.0`, no postinstall) | E2E runner in `test/` | `[VERIFIED: npm registry]` for version/engines/repo; see Legitimacy Audit for the seam result |
| Docker Engine / Compose | 29.9.3 / v5.7.0 (host) | Build/run, compose | `[VERIFIED: docker --version, docker compose version]` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `typescript` (test/) | 5.9.3, the same as `frontend/` | Type-check the Playwright specs (`tsc --noEmit`) | Optional; Playwright transpiles TS by itself. Do not use 7.x (`latest` is 7.0.2) |
| `@types/node` (test/) | `^22` (frontend has 22.20.8) | `child_process` / `http` types for docker control and the raw SSE probe | When specs call `execFileSync('docker', …)` |
| Python stdlib `urllib.request` | — | Docker HEALTHCHECK (slim images have no curl) | HEALTHCHECK command |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| globalSetup/globalTeardown that own detached containers | Playwright `webServer` running `docker run` attached | webServer SIGKILLs the process group unless `gracefulShutdown` is set (`[CITED: playwright.dev/docs/test-webserver]`), and the option is ignored on Windows. `docker restart` mid-suite would end the attached CLI. Detached containers are simpler to restart and to clean up |
| App-level SSE shutdown flag | `--timeout-graceful-shutdown` alone | The timeout alone works (3.3 s measured) but logs `ERROR: Cancel 1 running task(s)` plus a `CancelledError` traceback on every stop, and is longer than this daemon's ~3 s default stop timeout |
| App-level flag | `sse-starlette` (patches uvicorn's `handle_exit`) | New dependency, and prior research said not to add it `[CITED: .planning/research/STACK.md]` |
| Route-based SSE drop | `context.setOffline(true)` | **Does not work** for an open EventSource in Chromium (spiked) |
| Running as root | Non-root `USER` | The existing `finally-data` volume holds a root-owned `finally.db`, so a non-root image would fail to write to it. See Open Question 1 |

**Installation (test/ only; nothing new in frontend/ or backend/):**
```bash
cd test && npm init -y   # then edit package.json (private, scripts)
npm install -D --save-exact @playwright/test@1.66.0 typescript@5.9.3 @types/node@^22
npx playwright install chromium
```

**Version verification (run this session):** `npm view @playwright/test version` → `1.66.0`; `npm view typescript dist-tags` → `latest 7.0.2` (stay on 5.9.3); `npm view @types/node version` → `26.6.12` (use `^22` to match the frontend).

## Package Legitimacy Audit

Seam command: `gsd-tools query package-legitimacy check --ecosystem npm @playwright/test @types/node typescript`. It returned `SUS` for all three, with reasons `unknown-age, unknown-downloads, no-repository` and **null signals**. The seam's own lookup failed inside the sandbox, so this is **no observation**, not a negative finding. I checked manually against the registry:

| Package | Registry | Age | Downloads (wk) | Source Repo | Seam Verdict | Manual signals | Disposition |
|---------|----------|-----|----------------|-------------|--------------|----------------|-------------|
| `@playwright/test` | npm | 1.66.0 published 2026-12-10; 1.65.x since 2026-11 | 144,015,525 | `github.com/microsoft/playwright` | SUS (lookup failed) | no postinstall; `engines.node >=20` | Flagged: planner adds `checkpoint:human-verify` before install (protocol), low real risk |
| `typescript` | npm | long-lived | 489,073,567 | `github.com/microsoft/TypeScript` | SUS (lookup failed) | no postinstall; already in `frontend/` lock at 5.9.3 | Flagged (protocol); already trusted by the frontend lock |
| `@types/node` | npm | long-lived | not queried | `github.com/DefinitelyTyped/DefinitelyTyped` | SUS (lookup failed) | no postinstall; already in `frontend/` lock (22.20.8) | Flagged (protocol); already trusted by the frontend lock |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `@playwright/test`, `typescript`, `@types/node`. The flag comes only from the seam's failed lookup; registry evidence is clean. Per protocol, the planner inserts one `checkpoint:human-verify` before the `test/` install. `npx playwright install chromium` downloads browsers from Playwright's CDN. Browser builds are tied to the package version.

No new Python packages. LiteLLM is Phase 3's dependency; this phase only makes sure the Docker build installs it from the frozen lock.

## Architecture Patterns

### System Architecture Diagram

```
                         HOST (macOS / Linux / Windows)
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │ scripts/start_*.{sh,ps1} ──► .env exists? ──no──► copy .env.example (chmod 600) │
 │        │                                                                     │
 │        ├── image 'finally' present AND no --build? ──no──► docker build ─┐   │
 │        │                                                                  │   │
 │        └── container 'finally' running? ──yes──► print URL, exit 0       │   │
 │                    │no                                                    │   │
 │                    ▼                                                      ▼   │
 │   docker run -d --name finally -v finally-data:/app/db                 IMAGE │
 │      -p 127.0.0.1:8000:8000 --env-file .env --stop-timeout 10 finally        │
 │                    │                           ┌───────────────────────────┐ │
 │   poll 127.0.0.1:8000/api/health ──► print URL │ Dockerfile                │ │
 │                                                 │ stage 1 node:26-slim:     │ │
 │ docker compose up (same name/volume/port/env) ─┤  npm ci → next build → out│ │
 │                                                 │ stage 2 python:3.12-slim: │ │
 │ Playwright (test/, host)                        │  uv sync --locked --no-dev│ │
 │  globalSetup: docker build -t finally:e2e       │  COPY out → /app/static   │ │
 │   ├─► run finally-e2e   127.0.0.1:8001 LLM_MOCK │  mkdir /app/db            │ │
 │   └─► run finally-e2e-nokey 127.0.0.1:8002      │  CMD uvicorn --workers 1  │ │
 │  specs ──HTTP/SSE──► containers                 │   --timeout-graceful-5    │ │
 │  sse spec ──docker restart finally-e2e──►       └───────────────────────────┘ │
 │  globalTeardown: docker rm -f finally-e2e*  (never touches finally-data)      │
 └──────────────────────────────────────────────────────────────────────────────┘
                                   │
                     CONTAINER (one process, PID 1 = uvicorn)
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │ SIGTERM ─► chained handler: app.state.shutting_down.set() ─► uvicorn handle_exit│
 │              │                                                               │
 │              ▼                                                               │
 │  SSE generators see the flag ─► return ─► responses complete ─► conns close  │
 │              ▼                                                               │
 │  lifespan shutdown: cancel snapshot tasks ─► source.stop() ─► exit (<1 s)    │
 │  (backstop: --timeout-graceful-shutdown 5 cancels anything still open)       │
 │                                                                              │
 │  /api/* ─► FastAPI routes ─► SQLite /app/db/finally.db (finally-data volume) │
 │  /api/stream/prices ─► PriceCache (simulator task) ─► SSE every ~500 ms      │
 │  /* ─► app.frontend("/", /app/static)                                        │
 └──────────────────────────────────────────────────────────────────────────────┘
```

### Recommended Project Structure
```
finally/
├── Dockerfile                 # multi-stage (Pattern 1)
├── .dockerignore              # Pattern 2
├── docker-compose.yml         # Pattern 4b
├── .gitattributes             # *.sh eol=lf (Pitfall 7)
├── scripts/
│   ├── start_mac.sh           # Pattern 4 (chmod +x, committed as 100755)
│   ├── stop_mac.sh
│   ├── start_windows.ps1      # Pattern 5
│   └── stop_windows.ps1
├── backend/app/main.py        # + shutdown-signal chaining (Pattern 3)
├── backend/app/market/stream.py   # + stop when shutting down (Pattern 3)
├── backend/tests/test_shutdown.py # unit + subprocess SIGTERM test
└── test/
    ├── package.json / package-lock.json   # @playwright/test pinned exactly
    ├── playwright.config.ts
    ├── tsconfig.json
    ├── global-setup.ts / global-teardown.ts   # own the throwaway containers
    ├── support/{docker.ts, app.ts, money.ts, ids.ts}
    ├── e2e/*.spec.ts           # §12 scenarios against finally-e2e (mock)
    ├── nokey/*.spec.ts         # 503 path against finally-e2e-nokey
    ├── packaging/*.spec.ts     # persistence, script idempotency, image audit (opt-in project)
    └── README.md
```

### Pattern 1: Multi-stage Dockerfile (uv two-step sync, explicit paths)
**What:** Install dependencies in a cached layer, then the project. Set the DB and static paths explicitly. Use exec-form CMD with a single worker and a graceful timeout.
**When to use:** PKG-01/02.
**Why explicit env:** `_default_db_path()` already picks `/app/db` when that directory exists, and `resolve_static_dir()` already picks `/app/static`. Explicit env makes the contract visible and easy to grep, and protects it from future refactors.

The in-repo behavior this relies on, quoted verbatim:
- `backend/app/main.py:38-46` `[VERIFIED: Read]`: `def resolve_static_dir() -> Path | None:` / `"""FINALLY_STATIC_DIR if set; else /app/static (Docker, PLAN.md §11) or frontend/out."""` / `configured = os.environ.get("FINALLY_STATIC_DIR", "").strip()` / `for candidate in (_BACKEND_ROOT / "static", _BACKEND_ROOT.parent / "frontend" / "out"):`
- `backend/app/database/__init__.py:35-38` `[VERIFIED: Read]`: `"""FINALLY_DB_PATH if set and non-blank; otherwise the Docker or checkout default."""` / `configured = os.environ.get("FINALLY_DB_PATH", "").strip()`
- `backend/app/database/__init__.py:97-100` `[VERIFIED: Read]`: `init_db` does `path.parent.mkdir(parents=True, exist_ok=True)`, so the directory is created even if missing
- `backend/app/main.py:111-115` `[VERIFIED: Read]`: the frontend is served only if `(directory / "index.html").is_file()`; otherwise `"No frontend build at %s; serving the API only"`

See Code Examples → Dockerfile.

### Pattern 2: `.dockerignore` for a repo-root build context
**What:** Keep secrets, host virtualenvs, host `node_modules`, local databases and planning material out of the build context.
**Critical items:** the `.env` file (holds `OPENAI_API_KEY`); `**/.venv` (the host venv is macOS + Python 3.14, verified: `backend/.venv/lib/python3.14`); `**/node_modules` (darwin-native binaries; the host `frontend/node_modules` is 661 MB); `frontend/out` (a stale export would mask the fresh build); `backend/static` (a hand-copied export would be **merged** with the fresh `COPY --from=frontend`, leaving stale files); `db/` and `**/*.db*` (a db baked into `/app/db` would be **copied up into every new empty named volume** `[ASSUMED: Docker named-volume copy-up]`).

### Pattern 3: App-level SSE shutdown (fixes the STATE.md blocker)
**What:** During lifespan startup, wrap the SIGINT/SIGTERM handlers that uvicorn has already installed, so a signal first sets `app.state.shutting_down`, then delegates to uvicorn. The SSE route stops when the flag is set, as well as on client disconnect.
**Why it works:**
- uvicorn installs its handlers *before* lifespan startup. `uvicorn/server.py:89-90` `async def serve(...)` / `with self.capture_signals():` wraps `_serve`, which calls `await self.startup(...)` (l.106) → `await self.lifespan.startup()` (l.117) `[VERIFIED: Read of installed uvicorn 0.57.0 via sed]`.
- On shutdown, uvicorn only marks in-flight responses `keep_alive = False` and then waits for every connection to close. `httptools_impl.py:364-371`: `if self.cycle is None or self.cycle.response_complete: self.transport.close()` / `else: self.cycle.keep_alive = False`. `server.py:327-333`: `while self.server_state.connections and not self.force_exit: await asyncio.sleep(0.1)`. Without `timeout_graceful_shutdown` this loop never ends while an SSE generator runs `[VERIFIED: installed source]`.
- The current generator loops only on client disconnect. `backend/app/market/stream.py:62` `[VERIFIED: Read]`: `while not await is_disconnected():`, and `stream.py:77`: `price_events(cache, request.is_disconnected),`.

**Evidence:**
| Probe | Result |
|---|---|
| Current app, bare uvicorn, 1 SSE client, SIGTERM | **Still running after 12 s**; log stops at `Waiting for connections to close.` `[VERIFIED: local repro]` |
| Same with `--timeout-graceful-shutdown 3` | Exits in **3.28 s**; logs `ERROR: Cancel 1 running task(s), timeout graceful shutdown exceeded` + `ERROR: Exception in ASGI application` + `CancelledError` traceback, then `Application shutdown complete.` `[VERIFIED: local repro]` |
| Scratch FastAPI app with the chained handler + flag | Exits in **0.26 s**; clean log: `Shutting down` → `Waiting for application shutdown.` → `Application shutdown complete.` `[VERIFIED: local repro]` |
| Stale `finally:latest` container, SSE client, `docker stop -t 20` | **20.22 s, exit 137 (SIGKILL)**; `Application shutdown complete` never logged `[VERIFIED: local repro]` |
| busybox ignoring SIGTERM, plain `docker stop` | **3.15 s**, so this daemon's default stop timeout is about 3 s `[VERIFIED: local repro]` |

**Keep both layers:** the flag (fast, clean) and `--timeout-graceful-shutdown 5` (for an in-flight chat call of up to 30 s, or any future streaming route). Set the Docker stop timeout to 10 s explicitly everywhere so 5 s fits inside it.

### Pattern 4: Idempotent bash start/stop scripts (overridable names for testing)
**What:** Defaults match PLAN.md (`finally`, `finally-data`, port `8000`). Env overrides (`FINALLY_IMAGE`, `FINALLY_CONTAINER`, `FINALLY_VOLUME`, `FINALLY_PORT`) let the packaging specs run the real scripts against throwaway names without touching user data.
**Flow:** check docker installed/running → create `.env` from `.env.example` if missing (`chmod 600`) → build if `--build` or image missing (then remove the old container so the new image is used) → if running: print URL and exit 0 → else `docker rm -f` any stopped container and `docker run -d` → poll `http://127.0.0.1:$PORT/api/health` (up to 60 s, else print `docker logs --tail 50` and exit 1) → print URL → open browser unless `--no-open`.
**Prior art:** commit `e44eb92` (branch history) has a nearly identical `scripts/start_mac.sh` that is a good starting point. It is missing `--stop-timeout`, env overrides, `chmod 600` and the staleness warning `[VERIFIED: git show e44eb92:scripts/start_mac.sh]`.

### Pattern 4b: Compose parity
Validated with `docker compose config` (Compose v5.7.0) `[VERIFIED: local compose config]`: `volumes.finally-data.name: finally-data`; `ports: "127.0.0.1:8000:8000"` resolves to `host_ip: 127.0.0.1`; `env_file: [{path: .env, required: false}]` is accepted (optional since Compose 2.24.0 `[CITED: docs.docker.com/compose/how-tos/environment-variables/set-environment-variables]`); `stop_grace_period: 10s` is accepted. Use `image: finally` + `build: .` so compose and the scripts share one image tag, and `container_name: finally` so the stop scripts also stop a compose-started app and two copies can't run at once.

### Pattern 5: PowerShell scripts
Same flow as Pattern 4. `param([switch]$Build, [switch]$NoOpen)`; `Set-Location (Join-Path $PSScriptRoot '..')`; check `$LASTEXITCODE` after every `docker` call. **Do not** combine `$ErrorActionPreference = 'Stop'` with stderr redirection of native commands: in Windows PowerShell 5.1 that turns docker's stderr (e.g. "No such image") into a terminating error `[ASSUMED]`. Wait with `Invoke-WebRequest -UseBasicParsing -TimeoutSec 2`; open with `Start-Process $Url`. `pwsh` is **not installed** on this machine, so the Windows scripts can only be reviewed statically and need human verification on Windows.

### Pattern 6: SSE resilience in Chromium (spike results)
Spike: Playwright-core 1.66.0-alpha-2026-12-10 + chromium-1259, against a stdlib SSE server (`retry: 1000`, event every 200 ms), page using native `EventSource`:

| Mechanism | Observed `[VERIFIED: local spike]` | Use? |
|---|---|---|
| `context.setOffline(true)` for 4 s | Events kept arriving (count 8 → 27), `readyState` 1 (OPEN), **no error event** | **No**: tests nothing |
| Kill the server, wait 3.5 s, restart | `error` ×4 with `readyState` 0 (CONNECTING); reopened (`open`) after restart and events resumed | **Yes**: real drop (`docker restart`) |
| `page.route` → `route.fulfill` finite `text/event-stream` body (`retry: 300`), then `route.continue()` | `open` → `error` (rs 0) → `open`; real events flow through `continue()` | **Yes**: deterministic drop |
| `page.route` → `route.abort('failed')` | `error`, `readyState` 0 (browser keeps retrying) | Yes: "stream unreachable from the start" |

The app maps these to `data-state` values. `frontend/lib/market/priceStream.ts` (read in full via Bash `cat`) sets `"reconnecting"` when `source.readyState === EventSource.CONNECTING` on error, and `"disconnected"` only when the browser gives up (CLOSED). `components/StatusDot.tsx:8-13,27-28` `[VERIFIED: Read]`: `connecting: "Connecting…"`, `connected: "Live"`, `reconnecting: "Reconnecting…"`, `disconnected: "Offline · retrying"`; `data-testid="connection-status"` / `data-state={status}`. **Assert `/reconnecting|disconnected/` during the drop and `connected` after**, since both real drops and route drops leave the browser in CONNECTING.

**Two specs:**
1. Route-controlled drop (always runs): hold or fulfill the first request, end it, assert `reconnecting`, release (`unroute` or `continue`), assert `connected` and that `price-AAPL` changes again. Prior art: the `controlStream` helper in commit `e44eb92` `test/helpers.ts`.
2. Real drop (runs when the harness owns the container, i.e. `E2E_CONTAINER` is set): load the page, wait for `connected`, `docker restart -t 10 finally-e2e`, assert `reconnecting|disconnected`, then `connected` within 30 s and prices moving. This also checks the shutdown fix as a regression (restart is fast only if stop is fast).

### Pattern 7: Playwright harness that owns throwaway containers
- `globalSetup`: unless `BASE_URL` is set (external target), `docker build -t finally:e2e <repo>` (separate tag, so the user's `finally:latest` is untouched), then `docker rm -f` and `docker run -d` for **`finally-e2e`** (`-p 127.0.0.1:8001:8000 -e LLM_MOCK=true`, **no** `--env-file`, **no** `-v`) and **`finally-e2e-nokey`** (`-p 127.0.0.1:8002:8000`, no env at all). Poll `/api/health` on both. Export `E2E_CONTAINER=finally-e2e`.
- `globalTeardown`: `docker rm -f finally-e2e finally-e2e-nokey` (ignore errors). Never `docker volume prune`, `compose down -v`, or anything else that names `finally-data`.
- Config: `workers: 1`, `fullyParallel: false`, `use.baseURL` from `BASE_URL ?? http://127.0.0.1:8001`, viewport ≥ 1440×900 so the chat sidebar is docked (UI-SPEC: overlay drawer below 1280 px), `trace: 'retain-on-failure'`, `expect.timeout` 10 s. Projects: `e2e` (default), `nokey` (baseURL 8002), `packaging` (opt-in via `--project=packaging`).
- `beforeEach`: `POST /api/portfolio/reset` through the `request` fixture (no `Origin` header, so the same-origin guard lets it through: `backend/app/api/deps.py:51-53` `[VERIFIED: Read]` `origin = request.headers.get("origin")` / `if origin is None:` / `return`), then `page.goto('/')`, wait for `watchlist-row-AAPL` and `connection-status[data-state=connected]`.

### Pattern 8: Packaging specs (opt-in project)
- **Persistence (SC2):** volume `finally-e2e-persist` + container on 8003: run → add `PYPL` + buy 1 AAPL via API → `docker stop` (assert < 5 s) → `docker rm` → `docker build -t finally:e2e` (cached = "rebuild") → run a new container on the same volume → assert the position and watchlist survived → `docker rm -f` + `docker volume rm finally-e2e-persist` in `finally`.
- **Scripts (SC1):** copy `scripts/start_mac.sh`, `scripts/stop_mac.sh` and `.env.example` into a temp dir with the same layout, and run with `FINALLY_IMAGE=finally:e2e FINALLY_CONTAINER=finally-e2e-script FINALLY_VOLUME=finally-e2e-script-data FINALLY_PORT=8004 --no-open`. Assert: `.env` was created; the URL is printed; `docker port finally-e2e-script` shows `127.0.0.1:8004`; a second run exits 0 with "already running"; stop removes the container and the volume still exists; clean up the volume.
- **Image audit (SC3):** `docker run --rm --entrypoint sh finally:e2e -c 'test ! -e /app/.env && ! find / -xdev \( -name node_modules -o -name "*.db" -o -name .env \) -not -path "/proc/*" | grep -q . && ls /app/static/index.html'`.

### Anti-Patterns to Avoid
- **`setOffline` for SSE resilience:** spiked; it does not drop an open EventSource.
- **`waitForLoadState('networkidle')`:** never settles with SSE open.
- **`reuseExistingServer: true` on port 8000:** the tests would `reset` the user's real account on the `finally-data` volume.
- **`--env-file .env` on the E2E container:** a `MASSIVE_API_KEY` there would switch to Massive and break every price assertion. Keep the E2E container env explicit.
- **`VOLUME /app/db` in the Dockerfile:** every volume-less E2E/`docker run` would leave an anonymous volume behind. PLAN only needs the `-v` mount.
- **Shell-form CMD (`CMD uvicorn …`):** `/bin/sh` becomes PID 1 and swallows SIGTERM `[ASSUMED]`; use exec form.
- **Exact-price assertions:** fills are at a moving price; assert against the trade response.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Ending open SSE streams on shutdown | Custom connection registry / socket closing | Chained signal handler + flag checked by the existing generator; uvicorn `--timeout-graceful-shutdown` as backstop | Uvicorn already drains; the app only needs to finish its generators |
| Waiting for the app to be ready in tests | `sleep 10` | Poll `/api/health` (globalSetup), then `expect.poll` on UI state | Startup time varies (first build, LiteLLM import) |
| Fake SSE server for the drop test | A separate Node SSE server | `page.route` + `route.fulfill` / `route.continue()` (spiked) | Same origin, no extra process, real stream resumes |
| Python install in Docker | `pip install -r` / `pip install uv` | `COPY --from=ghcr.io/astral-sh/uv:0.13.15` + `uv sync --locked --no-dev` | Reproducible from `uv.lock`; fails on lock drift |
| Health check binary | Installing curl into the slim image | `python -c "urllib.request.urlopen(...)"` | No extra packages |
| Money parsing in E2E | Ad-hoc `parseFloat` | One `parseMoney` helper that handles `$`, `,` and **U+2212 `−`** | `frontend/lib/format.ts:10` `[VERIFIED: Read]` `const MINUS = "−";` |
| Compose volume naming | Relying on project prefix | `volumes: finally-data: { name: finally-data }` | Otherwise compose creates `finally_finally-data`, a second silent DB |

**Key insight:** every hard part of this phase is shutdown, signals or the network layer. Each one was measured this session; the planner should keep the measured behaviors as acceptance checks (stop < 2 s with an SSE client, compose config resolves `finally-data`, `setOffline` not used).

## Existing Runtime State (on this machine)

Not a rename phase, but there is local state that affects verification:

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | Volume `finally-data` (created 2026-12-15T01:43Z by an earlier build from another branch). `finally.db`: `user_version 0`, **schema identical** to `backend/app/database/schema.sql`, watchlist `AAPL…NFLX, VOO, VTI`, 0 positions, 11 trades `[VERIFIED: read-only mount + sqlite immutable=1]` | None in code: `init_db` keeps it and stamps `user_version = 1`. Tell the user that the first `start_mac.sh` run will show *their old* watchlist (VOO, VTI). Never delete it automatically |
| Live service config | None | None, verified by `docker ps -a` (no `finally` container) |
| OS-registered state | None | None |
| Secrets/env vars | Root `.env` exists (not read, per instructions) | Scripts must not overwrite an existing `.env` |
| Build artifacts | **Stale `finally:latest` image** (built 2026-12-15T01:21Z from branch commit `e44eb92`'s Dockerfile, 1.28 GB, no graceful-shutdown handling) | **On this machine `start_mac.sh` without `--build` would run the stale image** (Pitfall 1). Verification must use `--build`; recommend the revision-label staleness warning |

## Common Pitfalls

### Pitfall 1: "Build if not already built" runs a stale image
**What goes wrong:** `docker image inspect finally` succeeds (the stale image above), so the script skips the build and serves old code.
**How to avoid:** Build with `--label org.opencontainers.image.revision=$(git rev-parse HEAD 2>/dev/null || echo unknown)`. At start, compare the label to the current `HEAD` and print a one-line warning ("image built from an older commit; run with --build") when they differ. Don't auto-rebuild (PLAN says build if missing). All phase verification runs use `--build`.
**Warning signs:** UI lacks Phase 2/3 features; `docker image inspect -f '{{.Created}}' finally` is older than the last commit.

### Pitfall 2: SSE keeps the container from stopping
**What goes wrong:** `docker stop` waits out the full timeout, then SIGKILLs (exit 137), skipping lifespan shutdown (`source.stop()`, task cancellation). E2E `docker restart` becomes slow and flaky.
**How to avoid:** Pattern 3 (flag + `--timeout-graceful-shutdown 5`) and an explicit stop timeout of 10 s in scripts, compose and E2E.
**Warning signs:** `Waiting for connections to close.` as the last log line; exit code 137.

### Pitfall 3: Host `.venv` / `node_modules` / export leak into the build
See Pattern 2. Verify with the image-audit command. The host venv is Python 3.14/macOS and would break or shadow the image's 3.12 environment.

### Pitfall 4: `uv sync --frozen` hides lock drift
**What goes wrong:** `--frozen` installs whatever is in `uv.lock`, even if `pyproject.toml` changed (for example, Phase 3 adds LiteLLM and someone forgets to re-lock).
**How to avoid:** Use `--locked` in both sync steps; it errors when the lock is out of date `[CITED: uv docker guide uses --locked for the final sync]`. Phase 3 must commit the updated `uv.lock`.

### Pitfall 5: LiteLLM increases the image size and startup time
**What goes wrong:** The stale branch image's dependency layer is **778 MB** (LiteLLM's tree) `[VERIFIED: docker history finally:latest]`. Importing LiteLLM may also fetch a model cost map from the network at import `[ASSUMED, from .planning/research/STACK.md, LOW-web]`.
**How to avoid:** Set `ENV LITELLM_LOCAL_MODEL_COST_MAP=True` in the Dockerfile (harmless if unused). Expect a roughly 1 GB image; don't add a size budget. Phase 3 imports LiteLLM lazily (startup and no-key mode stay fast).

### Pitfall 6: `docker run --env-file` is not compose's `.env` parser
**What goes wrong:** `--env-file` takes values literally. `OPENAI_API_KEY="sk-…"` keeps the quotes, and `LLM_MOCK=false # note` includes the comment `[ASSUMED]`. Compose strips quotes. The same `.env` then behaves differently between the scripts and compose.
**How to avoid:** Keep `.env.example` unquoted, with comments on their own lines (as today: `.env.example:1-9` `[VERIFIED: Read]` has `OPENAI_API_KEY=`, `MASSIVE_API_KEY=`, `LLM_MOCK=false`, comments on separate lines). Add a header comment "no quotes, no inline comments". Phase 3 must treat an empty `OPENAI_API_KEY=` as absent (the start script creates exactly that), as `factory.py:15` already does for Massive: `api_key = os.environ.get("MASSIVE_API_KEY", "").strip()` `[VERIFIED: grep + read of factory.py lines 14-15]`.

### Pitfall 7: Script line endings and execute bit
**What goes wrong:** A Windows checkout with `core.autocrlf=true` converts `start_mac.sh` to CRLF (`/usr/bin/env: 'bash\r'` when run from WSL or Git Bash), and a file committed without +x fails with "permission denied".
**How to avoid:** `.gitattributes`: `*.sh text eol=lf` and `*.ps1 text eol=crlf`; `git update-index --chmod=+x scripts/*.sh` (verify `git ls-files -s scripts` shows `100755`). No `.gitattributes` exists today `[VERIFIED: git ls-files]`.

### Pitfall 8: E2E collides with the user's app or data
**What goes wrong:** The suite resets the account on whatever answers at its base URL.
**How to avoid:** Port 8001+, `finally-e2e*` names, no `reuseExistingServer`, no `-v` for the main suite, throwaway `finally-e2e-*` volumes only in packaging specs, cleanup in `finally` blocks.

### Pitfall 9: Mock-keyword collisions in chat specs
**What goes wrong:** Matching is a case-insensitive substring, first match wins in the order buy → sell → add → remove (PLAN.md §9 table). "address" contains `add`; "buyer" contains `buy`.
**How to avoid:** Use exactly `buy AAPL`, `sell AAPL`, `add PYPL`, `remove PYPL` and a neutral `hello` for the "anything else" row.

### Pitfall 10: Relational assertions on live data
**What goes wrong:** Prices move every ~500 ms, so a P&L sign or total can flip between two reads.
**How to avoid:** Read cash and fill price from the `POST /api/portfolio/trade` response (`page.waitForResponse`), and compare the header cash to `cash_balance` formatted as `$X,XXX.XX`. Read paired DOM values in **one** `page.evaluate` (e.g. heatmap tile `data-pnl-sign` together with its rect fill). Fresh start is deterministic: `header-total` = `header-cash` = `$10,000.00` (cash only).

### Pitfall 11: Windows `docker` behavior in the Playwright harness
**What goes wrong:** Playwright's `webServer.gracefulShutdown` is ignored on Windows `[CITED: playwright.dev/docs/test-webserver]`. That is one more reason to use detached containers and an explicit `docker rm -f` teardown. The E2E harness is documented as macOS/Linux-first.

## Code Examples

### Dockerfile
```dockerfile
# syntax=docker/dockerfile:1
# FinAlly: one image, one port (PLAN.md §11). Stage 1 builds the static Next.js export;
# stage 2 runs FastAPI, which serves the API, the SSE stream and that export.

# --- stage 1: frontend static export ---
FROM node:26-slim AS frontend
WORKDIR /frontend
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build                       # output: "export" -> /frontend/out

# --- stage 2: Python runtime ---
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 \
    LITELLM_LOCAL_MODEL_COST_MAP=True \
    FINALLY_DB_PATH=/app/db/finally.db \
    FINALLY_STATIC_DIR=/app/static \
    PATH="/app/.venv/bin:$PATH"
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=backend/uv.lock,target=uv.lock \
    --mount=type=bind,source=backend/pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-dev --no-install-project
COPY backend/ /app/
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev
COPY --from=frontend /frontend/out /app/static
RUN mkdir -p /app/db                    # the finally-data volume mounts here; no VOLUME line
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"]
# Single worker: the price cache and background tasks live in process memory (PLAN.md §6).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", \
     "--timeout-graceful-shutdown", "5"]
```
Notes: the uv pattern follows `[CITED: github.com/astral-sh/uv/blob/0.13.5/docs/guides/integration/docker.md]` (intermediate layer with `--no-install-project`, cache mount, `UV_LINK_MODE=copy`, `UV_COMPILE_BYTECODE=1`). `NEXT_TELEMETRY_DISABLED`, `UV_PYTHON_DOWNLOADS=never` and `LITELLM_LOCAL_MODEL_COST_MAP` are `[ASSUMED]` (harmless if ignored). `GIT_SHA` is passed by the scripts with `--build-arg GIT_SHA=$(git rev-parse HEAD)`.

### .dockerignore
```
# VCS, agent and planning material
.git
.github
.claude
.claude-plugin
.gsd
.planning
planning
independent-reviewer
# secrets and local data (PLAN.md §5, §11)
.env
.env.*
db/
**/*.db
**/*.db-*
# Python
**/.venv
**/__pycache__
**/.pytest_cache
**/.ruff_cache
**/.coverage
backend/static
backend/db
# Node
**/node_modules
frontend/.next
frontend/out
frontend/coverage
frontend/tsconfig.tsbuildinfo
# host-only
test/
scripts/
```

### Shutdown flag (backend/app/main.py + stream.py), Pattern 3
```python
# --- shutdown signal (main.py) ---
import signal
import threading
from collections.abc import Callable

def chain_shutdown_signals(flag: threading.Event) -> Callable[[], None]:
    """Set `flag` on SIGINT/SIGTERM, then run the handler that was there (uvicorn's).

    Uvicorn waits for open responses before lifespan shutdown, and an SSE stream never
    ends by itself, so streams watch this flag (STATE.md Phase 4 blocker). Returns a
    function that restores the previous handlers. No-op off the main thread.
    """
    if threading.current_thread() is not threading.main_thread():
        return lambda: None
    previous: dict[int, object] = {}
    for sig in (signal.SIGINT, signal.SIGTERM):
        prev = signal.getsignal(sig)

        def handler(signum, frame, prev=prev):
            flag.set()
            if callable(prev):
                prev(signum, frame)
            elif prev == signal.SIG_DFL:        # not under uvicorn: keep the default action
                signal.signal(signum, signal.SIG_DFL)
                signal.raise_signal(signum)

        signal.signal(sig, handler)
        previous[sig] = prev

    def restore() -> None:
        for sig, prev in previous.items():
            signal.signal(sig, prev)

    return restore

# in lifespan(), before yield:
#     app.state.shutting_down = threading.Event()
#     restore_signals = chain_shutdown_signals(app.state.shutting_down)
# in finally: restore_signals()

# --- stream route (stream.py) ---
@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    stopping = getattr(request.app.state, "shutting_down", None)

    async def should_stop() -> bool:
        return (stopping is not None and stopping.is_set()) or await request.is_disconnected()

    return StreamingResponse(
        price_events(cache, should_stop),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```
The shape was verified with the scratch app (0.26 s clean exit). The `SIG_DFL` branch is `[ASSUMED]`: it keeps SIGTERM fatal outside uvicorn, e.g. under pytest. Tests: (a) `price_events` ends when the flag is set; (b) lifespan installs and restores handlers; (c) a subprocess test starts uvicorn on a free port with a temp `FINALLY_DB_PATH`, opens `/api/stream/prices` with `httpx` streaming, sends SIGTERM, and asserts exit < 3 s plus `Application shutdown complete` and no `Cancel` in stderr.

### scripts/start_mac.sh (skeleton)
```bash
#!/usr/bin/env bash
# scripts/start_mac.sh: start FinAlly in Docker (macOS/Linux). Safe to run repeatedly (PLAN.md §11).
# Usage: scripts/start_mac.sh [--build] [--no-open]
set -euo pipefail
IMAGE="${FINALLY_IMAGE:-finally}"
CONTAINER="${FINALLY_CONTAINER:-finally}"
VOLUME="${FINALLY_VOLUME:-finally-data}"
PORT="${FINALLY_PORT:-8000}"
URL="http://localhost:${PORT}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cd "$ROOT"
BUILD=0; OPEN=1
for arg in "$@"; do case "$arg" in
  --build) BUILD=1 ;; --no-open) OPEN=0 ;;
  *) echo "Unknown option: $arg" >&2; exit 2 ;; esac; done
command -v docker >/dev/null || { echo "Docker is not installed." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running. Start Docker Desktop." >&2; exit 1; }
if [ ! -f .env ]; then cp .env.example .env; chmod 600 .env
  echo "Created .env from .env.example. Add OPENAI_API_KEY to .env to enable AI chat."; fi
if [ "$BUILD" -eq 1 ] || ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  docker build --build-arg GIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo unknown)" -t "$IMAGE" .
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
fi
# (staleness warning: compare image label org.opencontainers.image.revision with git HEAD)
if [ -n "$(docker ps -q -f "name=^${CONTAINER}$")" ]; then
  echo "FinAlly is already running."
else
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d --name "$CONTAINER" -v "${VOLUME}:/app/db" -p "127.0.0.1:${PORT}:8000" \
    --env-file .env --stop-timeout 10 "$IMAGE" >/dev/null
  for _ in $(seq 1 60); do curl -fs "http://127.0.0.1:${PORT}/api/health" >/dev/null && break; sleep 1; done
  curl -fs "http://127.0.0.1:${PORT}/api/health" >/dev/null || { docker logs --tail 50 "$CONTAINER"; exit 1; }
fi
echo "FinAlly is running at ${URL}"
echo "Stop it with scripts/stop_mac.sh (your data stays in the '${VOLUME}' volume)."
[ "$OPEN" -eq 1 ] && { command -v open >/dev/null && open "$URL" || { command -v xdg-open >/dev/null && xdg-open "$URL"; } || true; } >/dev/null 2>&1 || true
```
`stop_mac.sh`: `docker stop -t 10 "$CONTAINER" >/dev/null 2>&1 || true; docker rm "$CONTAINER" >/dev/null 2>&1 || true; echo "Stopped. Data kept in '$VOLUME'."`. It must never contain `volume rm`, `-v` on `rm`, or `prune` (add a grep check to verification).

### docker-compose.yml
```yaml
# docker-compose.yml: optional alternative to scripts/start_*.sh (PLAN.md §11).
name: finally
services:
  app:
    build: .
    image: finally
    container_name: finally
    ports:
      - "127.0.0.1:8000:8000"     # loopback only: no login (PLAN.md §11)
    env_file:
      - path: .env
        required: false           # a fresh clone runs without chat until .env exists
    volumes:
      - finally-data:/app/db
    stop_grace_period: 10s
volumes:
  finally-data:
    name: finally-data            # without this, Compose creates finally_finally-data
```
Validated with `docker compose config` this session. If `finally-data` was first created by `docker run`, Compose may warn that the volume "already exists but was not created by Docker Compose" `[ASSUMED]`. It still uses the volume. Don't set `external: true` (a fresh machine would then fail).

### test/playwright.config.ts (skeleton)
```ts
import { defineConfig, devices } from "@playwright/test";
const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:8001";
export default defineConfig({
  testDir: ".",
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
  fullyParallel: false,
  workers: 1,                       // one shared account; reset in beforeEach
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: BASE_URL, trace: "retain-on-failure", screenshot: "only-on-failure",
         viewport: { width: 1600, height: 1000 } },
  projects: [
    { name: "e2e", testMatch: "e2e/**/*.spec.ts", use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 1000 } } },
    { name: "nokey", testMatch: "nokey/**/*.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: process.env.NOKEY_URL ?? "http://127.0.0.1:8002", viewport: { width: 1600, height: 1000 } } },
    { name: "packaging", testMatch: "packaging/**/*.spec.ts" },  // run explicitly: --project=packaging
  ],
});
```
Port numbers, container names and project names are recommendations (Claude's discretion), not repo values.

### Selector map (values quoted from source this session)
```ts
// test/support/ids.ts
export const ID = {
  total: "header-total", cash: "header-cash", pnl: "header-pnl",
  conn: "connection-status", reset: "reset-button", resetConfirm: "reset-confirm", resetCancel: "reset-cancel",
  row: (t: string) => `watchlist-row-${t}`, price: (t: string) => `price-${t}`,
  remove: (t: string) => `watchlist-remove-${t}`, select: (t: string) => `watchlist-select-${t}`,
  addInput: "watchlist-add-input", addSubmit: "watchlist-add-submit", addError: "watchlist-add-error",
  tradeTicker: "trade-ticker", tradeQty: "trade-quantity", buy: "trade-buy", sell: "trade-sell", tradeMsg: "trade-message",
  position: (t: string) => `position-row-${t}`, positions: "positions-table",
  heatmap: "heatmap", tile: (t: string) => `heatmap-tile-${t}`, pnlChart: "pnl-chart", chatSlot: "chat-slot",
} as const;
```
Provenance `[VERIFIED: Read]`:
- `Header.tsx:96,107,115,140`: `data-testid="header-total"`, `"header-cash"`, `"header-pnl"`, `"reset-button"`
- `ResetDialog.tsx:67,75`: `"reset-cancel"`, `"reset-confirm"`
- `WatchlistRow.tsx:90,108,122,137`: `` `watchlist-row-${ticker}` ``, `` `watchlist-select-${ticker}` ``, `` `price-${ticker}` ``, `` `watchlist-remove-${ticker}` ``
- `AddTickerForm.tsx:90,108,119`: `"watchlist-add-input"`, `"watchlist-add-submit"`, `isError ? "watchlist-add-error" : "watchlist-add-notice"`
- `TradeBar.tsx:132,147,162,174,185`: `"trade-ticker"`, `"trade-quantity"`, `"trade-buy"`, `"trade-sell"`, `"trade-message"`
- `PositionsTable.tsx:74`: `` `position-row-${ticker}` ``
- `Heatmap.tsx:229-231`: `` `heatmap-tile-${name}` ``, `data-pnl-sign={sign}`
- `PnlChart.tsx:227-228`: `"pnl-chart"`, `data-points={plotted.length}`
- `StatusDot.tsx:27-28`: `"connection-status"`, `data-state={status}`
- `Workstation.tsx:92-93`: `data-slot="chat"`, `data-testid="chat-slot"`

`"heatmap"` and `"positions-table"` come via `Panel testId` (grep-only: `Heatmap.tsx:94 testId="heatmap"`, `PositionsTable.tsx:175 testId="positions-table"`); confirm before relying on them `[ASSUMED]`. `Sign` values `"up" | "down" | "flat"` are from `lib/format.ts:12` `[VERIFIED: Read]`.

Note: `watchlist-remove-*` is `opacity-0` until hover or focus (`WatchlistRow.tsx:141` `[VERIFIED: Read]`). Playwright's `click()` hovers first, so this works, but don't assert `toBeVisible()` on it before hovering.

### Money helper
```ts
// test/support/money.ts: "$10,000.00", "−$12.30" (U+2212, lib/format.ts:10), "—" -> null
export function parseMoney(text: string): number | null {
  const t = text.trim();
  if (t === "—") return null;
  const negative = t.includes("−") || t.startsWith("-");
  const n = Number(t.replace(/[^0-9.]/g, ""));
  return negative ? -n : n;
}
export const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
```
`usd` mirrors `lib/format.ts:14-19` `[VERIFIED: Read]` (`style: "currency"`, `currency: "USD"`, 2/2 fraction digits).

### Buy spec (relational)
```ts
test("buy shares: cash drops by the fill, position appears", async ({ page }) => {
  await page.getByTestId(ID.tradeTicker).fill("AAPL");
  await page.getByTestId(ID.tradeQty).fill("1");
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith("/api/portfolio/trade") && r.request().method() === "POST"),
    page.getByTestId(ID.buy).click(),
  ]);
  expect(res.status()).toBe(200);
  const trade = await res.json();            // {ticker, side, quantity, price, executed_at, cash_balance}
  expect(trade.cash_balance).toBeCloseTo(10000 - trade.price, 2);
  await expect(page.getByTestId(ID.cash)).toHaveText(usd(trade.cash_balance));
  await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();
  await expect(page.getByTestId(ID.tile("AAPL"))).toBeVisible();
  await expect.poll(async () => Number(await page.getByTestId(ID.pnlChart).getAttribute("data-points"))).toBeGreaterThanOrEqual(2);
});
```
The trade response shape is from PLAN.md §8. The error strings for failure assertions come from `backend/app/services/trading.py:95,101` `[VERIFIED: Read]`, `raise TradeRejected("Insufficient cash")` and `raise TradeRejected("Insufficient shares")`, and from `services/portfolio.py:189` (grep): `f"No price available for {ticker}"`.

### Real SSE drop spec
```ts
import { execFileSync } from "node:child_process";
test("SSE: a real server restart drops the stream and the app reconnects", async ({ page }) => {
  test.skip(!process.env.E2E_CONTAINER, "needs a harness-owned container");
  const conn = page.getByTestId(ID.conn);
  await expect(conn).toHaveAttribute("data-state", "connected");
  // Record every state the pill passes through, so a fast restart can't hide the drop.
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="connection-status"]')!;
    (window as any).__connStates = [el.getAttribute("data-state")];
    new MutationObserver(() => (window as any).__connStates.push(el.getAttribute("data-state")))
      .observe(el, { attributes: true, attributeFilter: ["data-state"] });
  });
  execFileSync("docker", ["restart", "-t", "10", process.env.E2E_CONTAINER!]);
  await expect(conn).toHaveAttribute("data-state", "connected", { timeout: 30_000 });
  // the browser saw the drop: CONNECTING after error (spike B) -> "reconnecting"
  const seen: string[] = await page.evaluate(() => (window as any).__connStates);
  expect(seen.some(s => s === "reconnecting" || s === "disconnected")).toBe(true);
  const price = page.getByTestId(ID.price("AAPL"));
  const first = await price.innerText();
  await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);
});
```
The `MutationObserver` records transitions because a fast restart can finish before Playwright samples a direct `reconnecting` assertion. The route-controlled spec (Pattern 6, spec 1) holds the reconnect open and can assert `reconnecting` directly.

## Phase 3 Assumptions (planner: confirm against Phase 3's plans/summaries)

| # | Phase 4 assumes | Basis | If wrong |
|---|---|---|---|
| P3-1 | `POST /api/chat {message}` returns PLAN.md §8's assistant shape; `GET /api/chat` returns `{"messages": [...]}` oldest first | PLAN.md §8 | Chat spec assertions and the API smoke break |
| P3-2 | `LLM_MOCK=true` follows PLAN.md §9's table exactly: `buy` → "Buying 1 share of AAPL." + buy 1 AAPL; `sell` → "Selling 1 share of AAPL." (fails with nothing held); `add` → "Adding PYPL to your watchlist."; `remove` → "Removing PYPL from your watchlist."; else "This is a mock response." | PLAN.md §9, CHAT-07 | Text assertions break |
| P3-3 | A failed mock sell reports `status: "failed"` with error text containing "Insufficient shares" (from the shared service) | `trading.py:101` + CHAT-04 | Use a looser `/insufficient/i` match |
| P3-4 | An empty `OPENAI_API_KEY=` (exactly what `start_mac.sh` writes) counts as absent → 503; `LLM_MOCK` is checked before the key | PLAN.md §5, prior research PITFALLS | The no-key container spec fails, or mock mode wrongly 503s |
| P3-5 | Reset clears chat history server-side, and the chat UI clears on reset | PLAN.md §8 Reset Rules, PORT-07 | `beforeEach` isolation leaks messages between tests |
| P3-6 | The chat panel is docked and expanded at desktop width (≥1280 px) inside `aside[data-testid="chat-slot"]` | 02-UI-SPEC "Phase 3 Reservations" | Specs must open the drawer first |
| P3-7 | Chat test ids (proposed; Phase 3 should adopt or publish its own): `chat-input`, `chat-send`, `chat-message` (+ `data-role="user|assistant"`), `chat-receipt` (+ `data-kind="trade|watchlist"`, `data-status="executed|failed"`), `chat-loading`, `chat-notice` (503), `chat-retry` | None yet: the UI-SPEC reserves only `chat-slot` | Rename in `support/ids.ts` only. Fallback: role/text locators scoped to `chat-slot` |
| P3-8 | The 503 notice text mentions `OPENAI_API_KEY` | CHATUI-04 | Loosen to the notice test id |
| P3-9 | LiteLLM is pinned exactly in `pyproject.toml`, and `uv.lock` is committed and current | STATE.md blockers, CHAT-02 | `uv sync --locked` fails the Docker build (that's intended) |

## TEST-01 / TEST-02 Audit Matrix (PLAN.md §12)

**Backend (pytest), baseline 321 passed in 7.0 s, ruff check + format clean** `[VERIFIED: local run]`

| §12 bullet | Covered by (file::examples) | Status |
|---|---|---|
| Simulator valid prices, GBM math | `market/test_simulator.py::test_prices_stay_positive_even_with_huge_volatility`, `::test_log_return_statistics_match_gbm`, `::test_sector_correlation`, `::test_events_move_price_two_to_five_percent` | Covered |
| Massive parsing | `market/test_massive.py` (26 tests: `test_pick_price_fallback_order`, `test_parse_snapshot_reference_and_timestamp`, …) | Covered |
| Both sources conform to the interface | `market/test_contract.py` (4 tests) | Covered |
| Trade execution, P&L, edge cases (oversell, insufficient cash, sell at a loss) | `services/test_trading.py::test_selling_more_than_held_is_rejected_and_changes_nothing`, `::test_buy_one_cent_short_is_rejected_and_changes_nothing`, `::test_sell_at_a_loss_keeps_the_average_cost_and_credits_cash`; `services/test_valuation.py` | Covered |
| Overlapping trades | `services/test_concurrency.py` (4), `api/test_reset_history.py::test_a_trade_racing_a_reset_lands_entirely_before_or_after_it` | Covered |
| Snapshot cleanup tiers, first/latest, idempotent | `services/test_snapshot_math.py` (30), `services/test_snapshot_service.py::test_a_second_cleanup_deletes_nothing` | Covered |
| History ≤500 points, time-spaced, first + latest | `api/test_reset_history.py::test_history_is_capped_at_500_points_spaced_by_time` + snapshot math | Covered |
| LLM structured-output parsing (valid + malformed), chat flow | none yet (`backend/tests/llm/` holds only `__pycache__`) | **Phase 3 delivers; Phase 4 audits** |
| API routes: status codes, shapes, errors | `api/test_http_contract.py` (20), `test_trade_routes.py` (16), `test_watchlist.py` (18), `test_portfolio_read.py` (9), `test_reset_history.py` (7) | Covered for non-chat routes; chat routes are Phase 3's |
| **New in Phase 4** | SSE shutdown flag unit test, lifespan signal chaining test, uvicorn SIGTERM subprocess test | **Gap: add** |

**Frontend (Vitest + RTL), baseline 393 passed, 1 skipped (`features/perf.spike.test.tsx` gated by `FINALLY_PERF`), tsc clean, eslint clean** `[VERIFIED: local run]`

| §12 bullet | Covered by | Status |
|---|---|---|
| Component rendering with mock data | `features/*/**.test.tsx`, `components/primitives.test.tsx`, `features/conformance.test.tsx` | Covered |
| Flash triggers on price change | `components/livePrice.test.tsx` (FlashPrice), `lib/market/marketStore.test.ts` | Covered (Phase 4 confirms in the audit) |
| Watchlist CRUD | `features/watchlist/WatchlistPanel.test.tsx` | Covered |
| Portfolio calculations | `hooks/useLivePortfolio.test.tsx`, `lib/portfolio/*` | Covered |
| Chat rendering, receipts, loading | none yet | **Phase 3 delivers; Phase 4 audits** |

Phase 4's TEST-01/02 deliverable is a short `COVERAGE.md`-style table (as in `01-backend-trading-api/COVERAGE.md`) that maps each §12 bullet to named tests after Phase 3 lands, with gaps filled.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `pip install uv` / `pip install -r` in images | `COPY --from=ghcr.io/astral-sh/uv:<ver>` + `uv sync --locked --no-install-project` layering | uv Docker guide (current 0.13.x docs) | Reproducible, cached dependency layer |
| `env_file: .env` (required) | `env_file: [{path, required: false}]` | Compose 2.24.0 | Compose works on a fresh clone |
| Playwright `webServer.port` | `webServer.url` (`port` deprecated) | Current Playwright docs | Irrelevant here: we use globalSetup |
| Relying on Docker's 10 s stop default | Explicit `--stop-timeout` / `stop_grace_period` | Observed ~3 s default on this Docker Desktop 29.9.3 | Without it, shutdown behavior varies by machine |

**Deprecated/outdated:** `context.setOffline` as an SSE-drop tool (does not affect open EventSource connections in Chromium, spiked); `--frozen` for production builds (hides lock drift; use `--locked`).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Docker copies image content at the mount path into a new empty named volume (so a baked db would seed volumes) | Pattern 2 | Low: the `.dockerignore` excludes dbs either way |
| A2 | `NEXT_TELEMETRY_DISABLED`, `UV_PYTHON_DOWNLOADS=never`, `LITELLM_LOCAL_MODEL_COST_MAP=True` behave as described | Dockerfile | Low: unknown env vars are ignored |
| A3 | Shell-form CMD makes `/bin/sh` PID 1 and swallows SIGTERM | Anti-patterns | Low: exec form is used regardless |
| A4 | Windows PowerShell 5.1 turns redirected native stderr into a terminating error under `ErrorActionPreference=Stop` | Pattern 5 | Medium: a script that aborts on "No such image". Verify on Windows |
| A5 | `docker run --env-file` keeps quotes and inline comments literally | Pitfall 6 | Medium: a quoted key would fail auth |
| A6 | Compose warns (not errors) when `finally-data` exists but was not created by Compose | Compose example | Low: cosmetic |
| A7 | The `SIG_DFL` fallback branch in `chain_shutdown_signals` keeps SIGTERM fatal outside uvicorn | Shutdown code | Low: covered by a unit test |
| A8 | `heatmap` / `positions-table` test ids arrive through `Panel`'s `testId` prop (grep-only) | Selector map | Low: confirm when writing specs |
| A9 | Phase 3 assumptions P3-1 … P3-9 | Phase 3 Assumptions | Medium: chat specs need edits |
| A10 | LiteLLM import fetches a remote cost map unless `LITELLM_LOCAL_MODEL_COST_MAP=True` | Pitfall 5 | Low: slower startup only |
| A11 | Next 16 `next build` in `node:26-slim` succeeds with the committed lock (Linux binaries present, local fonts) | Dockerfile | Medium: verify with the first `docker build` (a `checkpoint` in the plan) |

## Open Questions

1. **Run the container as root or as a non-root user?**
   - What we know: PLAN.md doesn't say. The existing `finally-data` volume holds a root-owned `finally.db`; a non-root image would fail to write to it unless an entrypoint chowns it.
   - Recommendation: stay root (python:3.12-slim default). The port is loopback-only, and the image holds no secrets. Record it as an accepted risk in the security section of the phase. Revisit before any cloud deployment.
2. **Should the main E2E suite also run the packaging specs (persistence, scripts)?**
   - What we know: they are slower (build, volume, extra containers) and need the docker CLI.
   - Recommendation: separate `packaging` project, run explicitly in the phase verification (`npx playwright test --project=packaging`); the default `npm test` runs `e2e` + `nokey`.
3. **How is the 503 *UI notice* tested when Phase 3's test ids are unknown?**
   - Recommendation: the `nokey` project uses the real no-key container (API 503 + notice visible inside `chat-slot`). Update the locator after Phase 3 publishes its ids (P3-7).
4. **Windows script verification:** `pwsh` is not available on this machine. Recommendation: a `checkpoint:human-verify` on a Windows host (or skip with a documented manual check).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker Engine (Desktop) | Build/run, E2E, packaging specs | ✓ (daemon running; the sandbox blocks the socket, so commands need sandbox-off) | 29.9.3, aarch64, 14 CPU, ~8 GB | — |
| Docker Compose | PKG-04 | ✓ | v5.7.0 | — |
| buildx (BuildKit cache/bind mounts) | Dockerfile `RUN --mount` | ✓ | v0.38.1 | — |
| `node:26-slim` | Build stage | ✓ cached | Node 26.15.0 | Pull at build |
| `python:3.12-slim` | Runtime stage | ✓ cached | 3.12.16 | Pull at build |
| `ghcr.io/astral-sh/uv:0.13.15` | uv binary | ✓ cached as `:latest` (= 0.13.15) | 0.13.15 | Pull the pinned tag at build |
| Node (host) | Playwright, Vitest | ✓ | 22.15.0 (Vitest 5 needs ≥22.12; Playwright needs ≥20) | — |
| npm (host) | test/ install | ✓ | 10.9.2 | — |
| Playwright Chromium | E2E | ✓ cached (`chromium-1259`) | via `npx playwright install chromium` | Download at install |
| uv (host) | backend tests | ✓ | 0.12.15 (backend `.venv` on Python 3.14.2) | — |
| curl (host) | start_mac.sh health wait | ✓ (macOS default) | — | — |
| `pwsh` | Running the Windows scripts | ✗ | — | Manual Windows verification |
| SSE through Docker Desktop port forwarding | Live prices in the container | ✓ No buffering: 8 events in 3 s at ~0.5 s spacing (`[0.0, 0.42, 0.95, 1.43, 1.97, 2.47, 2.96, 3.45]`) via `127.0.0.1` mapping, same uvicorn 0.57.0 + StreamingResponse | — | — |

**Missing dependencies with no fallback:** none blocking.
**Missing dependencies with fallback:** `pwsh` (Windows scripts are verified manually).
**Sandbox note for executors:** Docker socket access, local port binding (uvicorn/Playwright) and npm registry access were all blocked by this session's sandbox. Executors running `docker` or Playwright will hit the same restrictions; the user can allow them via `/sandbox` (`sandbox.network.allowLocalBinding: true`, Docker socket path).

## Verification Commands

```bash
# TEST-04: all suites + lint
cd backend && uv run pytest -q && uv run ruff check . && uv run ruff format --check .
cd frontend && npm test && npm run lint && npm run typecheck
cd test && npm ci && npx playwright test --project=e2e --project=nokey
cd test && npx playwright test --project=packaging          # persistence, scripts, image audit

# PKG checks
docker build -t finally . && docker run --rm --entrypoint sh finally -c 'ls -a /app /app/db; test ! -e /app/.env'
grep -nE -- '-p [0-9]|"8000:8000"|0\.0\.0\.0:8000' scripts docker-compose.yml   # expect no non-loopback mapping
grep -nE 'volume rm|prune|down -v|rm -v' scripts/stop_*                         # expect nothing
docker compose config | grep -A1 'finally-data:'                                # name: finally-data
# shutdown: stop with an SSE client connected must take < 2 s and exit 0/143, not 137
```

## Security Domain

`security_enforcement: true`, ASVS level 1, block on high.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | No (PLAN.md: no login) | Compensated by loopback-only publishing |
| V3 Session Management | No | — |
| V4 Access Control | Partially | Loopback binding everywhere (`127.0.0.1:` in scripts, compose, E2E); the existing same-origin guard on state-changing routes (`deps.py:45-62`) |
| V5 Input Validation | No new inputs | Script args: allow-list (`--build`, `--no-open`), unknown → exit 2 |
| V6 Cryptography | No | — |
| V7 Error/Logging | Yes | Scripts never echo `.env`; app logs never print env; `docker logs --tail 50` only on a failed start |
| V10 Malicious Code / supply chain | Yes | Pinned base tags + uv `0.13.15`; `uv sync --locked`; `npm ci`; exact `@playwright/test@1.66.0` with a committed `test/package-lock.json`; LiteLLM pinned by Phase 3 |
| V14 Configuration | Yes | `.dockerignore` keeps `.env`/db/venv/node_modules out; `.env` created `chmod 600`; HEALTHCHECK on loopback inside the container; no `VOLUME` side effects |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Port published on all interfaces lets LAN users trade and spend OpenAI credit | Elevation / Spoofing | `-p 127.0.0.1:8000:8000` everywhere; grep check in verification |
| `.env` (API key) baked into an image layer | Information disclosure | `.dockerignore` (`.env`, `.env.*`); image audit `test ! -e /app/.env` |
| E2E suite wipes the user's real portfolio | Tampering | Separate port/names, no volume, no `reuseExistingServer`, teardown limited to `finally-e2e*` |
| Stop script deletes user data | Tampering / DoS | Stop scripts never remove volumes; grep check |
| Compromised dependency at build | Tampering | Lockfiles + `--locked`/`npm ci`, exact pins, human-verify checkpoint before the test/ install |
| SIGKILL on stop mid-write | Tampering (integrity) | Graceful shutdown fix; SQLite WAL keeps committed transactions durable; stop budget of 10 s |
| DNS rebinding against the loopback port | Spoofing | Residual risk D-2, accepted in Phase 1 UAT. No new exposure |
| Container runs as root | Elevation | Accepted risk (Open Question 1): loopback-only, no secrets in the image |

## Sources

### Primary (HIGH confidence)
- Local reproductions this session: uvicorn SIGTERM hang (bare process and container), `--timeout-graceful-shutdown 3` timing, the app-level flag scratch app, the Docker default stop timeout, SSE cadence through Docker Desktop port forwarding, the Chromium EventSource spike (setOffline / server kill / route.fulfill + continue / route.abort), the read-only volume schema check, `docker compose config` validation
- Installed source: `backend/.venv/.../uvicorn/server.py` (l.45-50, 89-117, 285-343, 365-369), `uvicorn/protocols/http/httptools_impl.py` (l.356-371, 582-596)
- Repo files read this session: `backend/app/main.py`, `backend/app/market/stream.py`, `backend/app/database/__init__.py`, `backend/app/database/schema.sql`, `backend/app/api/deps.py`, `backend/app/api/headers.py`, `backend/app/services/trading.py`, `frontend/next.config.ts`, `frontend/package.json`, `frontend/lib/market/priceStream.ts`, `frontend/components/StatusDot.tsx`, `frontend/lib/format.ts`, feature components listed in the selector map, `.env.example`
- Test baselines: backend pytest (321 passed), ruff check/format, frontend vitest (393 passed / 1 skipped), tsc, eslint
- npm registry (`npm view`, api.npmjs.org downloads): `@playwright/test` 1.66.0, `typescript` dist-tags, `@types/node`

### Secondary (MEDIUM confidence)
- Context7 `/websites/playwright_dev`: webServer options (gracefulShutdown, reuseExistingServer, url, timeout; Windows caveat; Docker needs SIGTERM)
- Context7 `/astral-sh/uv` (docs/guides/integration/docker.md @0.13.5): intermediate layers, cache mounts, `UV_LINK_MODE=copy`, `UV_COMPILE_BYTECODE`
- Context7 `/websites/docker_compose`: optional `env_file` (`required: false`, 2.24.0+), project naming
- Prior art in git history: commit `e44eb92` (`Dockerfile`, `scripts/start_mac.sh`, `test/helpers.ts` `controlStream`, `test/e2e/sse.spec.ts`, `test/playwright.config.ts`)
- `.planning/research/PITFALLS.md` (Pitfalls 15-16), `.planning/research/STACK.md` (Dockerfile outline, versions as of 2026-12-14)

### Tertiary (LOW confidence)
- PowerShell 5.1 native-stderr behavior, `--env-file` quoting, Compose's existing-volume warning, LiteLLM cost-map fetch (all `[ASSUMED]`, see Assumptions Log)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Images and versions were inspected locally, the npm registry was queried, and the uv pattern comes from the official guide
- Architecture (shutdown, SSE, Docker): HIGH. Every key behavior was reproduced this session
- Playwright harness: MEDIUM. Docs plus spike; the full suite has not run against this app's container yet
- PowerShell scripts: MEDIUM-LOW. No `pwsh` available; static only
- Phase 3 coupling: MEDIUM. Based on the PLAN.md contract and UI-SPEC reservations; chat test ids are proposals

**Research date:** 2026-12-15
**Valid until:** 2027-01-14 (30 days; recheck `@playwright/test`, the uv tag and base-image patch versions when planning if later)
