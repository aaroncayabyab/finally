# FinAlly end-to-end and packaging tests

Playwright suites that run from the host against throwaway Docker containers (PLAN.md §12). Unit
tests live in `backend/` (pytest) and `frontend/` (Vitest); this folder holds only the browser and
packaging checks and their Node dependencies, so none of it reaches the production image.

## What is covered

### `e2e` project (the main suite, `npm --prefix test test`)

| Spec | PLAN.md §12 scenario |
|---|---|
| `e2e/fresh-start.spec.ts` | Fresh start: default watchlist, $10,000 cash, prices streaming |
| `e2e/watchlist.spec.ts` | Add and remove a ticker (plus duplicate, invalid and held-ticker removal) |
| `e2e/trading.spec.ts` | Buy shares; sell shares (partial and full); insufficient cash and shares shown inline |
| `e2e/portfolio-viz.spec.ts` | Portfolio visualization: heatmap sized and colored by P&L, P&L chart has points |
| `e2e/chat.spec.ts` | AI chat (mocked): reply, executed and failed trade receipts, history after a reload |
| `e2e/reset.spec.ts` | Reset: confirmation, then $10,000 and the default watchlist |
| `e2e/sse.spec.ts` | SSE resilience: a dropped stream and a real container restart both reconnect |

### `nokey` project (runs with the main suite)

| Spec | Requirement |
|---|---|
| `nokey/chat-unavailable.spec.ts` | PKG-05: without `OPENAI_API_KEY`, chat returns 503 and everything else works |

### `packaging` project (opt-in, `npm --prefix test run test:packaging`)

| Spec | Requirement |
|---|---|
| `packaging/image.spec.ts` | PKG-01: no `.env`, `node_modules`, database or dev-only package in the image; one worker with the 5 s graceful-shutdown backstop; HEAD revision label; healthy; `docker stop` in 3 s or less with an SSE client connected |
| `packaging/persistence.spec.ts` | PKG-02: a position, a watchlist change and a chat exchange survive stop, removal, a rebuild and a new container on the same volume |
| `packaging/scripts.spec.ts` | PKG-03: the real `scripts/start_mac.sh` and `scripts/stop_mac.sh` create `.env` with mode 600, warn about a stale image, publish on 127.0.0.1 only, are idempotent, keep the volume and reject unknown options |
| `packaging/compose.spec.ts` | PKG-04: `docker compose up` publishes on 127.0.0.1 with the volume named exactly as configured; `down` keeps it and a second `up` sees the same data |

## Prerequisites

- Docker running (Docker Desktop on macOS)
- Node 20 or later

## Commands

Run from the repository root:

```bash
npm --prefix test ci                    # install the locked test dependencies
npm --prefix test run install-browsers  # Chromium for Playwright
npm --prefix test test                  # e2e + nokey projects
npm --prefix test run test:packaging    # packaging project
npm --prefix test run typecheck         # tsc over the specs and support code
```

Each run builds the image first (Docker's layer cache makes repeat builds fast).

## What the harness creates, and removes

| Resource | Used by | Notes |
|---|---|---|
| Image `finally:e2e` | every project | Built by global setup with the HEAD commit as its revision label; kept between runs as a build cache |
| Container `finally-e2e` on 127.0.0.1:8001 | `e2e` | Only `LLM_MOCK=true`; no env file, no volume, so every run starts with a fresh database |
| Container `finally-e2e-nokey` on 127.0.0.1:8002 | `nokey` | No environment at all |
| Container `finally-e2e-stop` on 127.0.0.1:8007 | `packaging/image.spec.ts` | Stop-timing check |
| Container `finally-e2e-persist` on 127.0.0.1:8003, volume `finally-e2e-persist-data`, image tag `finally:e2e-persist` | `packaging/persistence.spec.ts` | |
| Container `finally-e2e-script` on 127.0.0.1:8004, volume `finally-e2e-script-data` | `packaging/scripts.spec.ts` | Scripts run from a temporary copy of the repo layout |
| Compose project `finally-e2e-compose`, container `finally-e2e-compose` on 127.0.0.1:8006, volume `finally-e2e-compose-data` | `packaging/compose.spec.ts` | Compose runs from a temporary copy with no `.env` |

Global teardown removes the two main containers, and each packaging spec removes its own
resources in `finally` or `afterEach`, so a finished run leaves only the `finally:e2e` image.
A run after an interrupted one first removes any leftovers with the same names.

## Safety rules

- The harness never reads the project's `.env`. Test containers get an explicit environment, and
  the scripts and compose file run only from temporary copies (a blank `.env` created from
  `.env.example`, or none), so no real API key reaches a test container or a log.
- Port 8000 is refused: it belongs to your own FinAlly container, and the suite resets the
  account it talks to.
- Every container and volume the suite removes must be named `finally-e2e*`, checked by
  `assertThrowaway` before each Docker call. The only image it removes is `finally:e2e-persist`.
  It never touches the `finally` container, your data volume or the `finally` image, and never
  cleans up Docker resources in bulk.
- Everything is published on 127.0.0.1 only.

## Environment variables

| Variable | Default | Effect |
|---|---|---|
| `E2E_PORT` | `8001` | Host port of `finally-e2e` (8000 is refused) |
| `E2E_NOKEY_PORT` | `8002` | Host port of `finally-e2e-nokey` (must differ from `E2E_PORT`) |
| `E2E_SKIP_BUILD` | unset | `1` reuses the existing `finally:e2e` image instead of building. The packaging label check then fails if the image was built from another commit |
| `E2E_KEEP` | unset | `1` leaves `finally-e2e` and `finally-e2e-nokey` running after the run, for debugging; the next run replaces them |

## Platform notes

The harness is macOS/Linux-first: it shells out to `docker`, `git` and `bash`, and the script
spec runs the bash start/stop scripts, so it is skipped on Windows. The Windows PowerShell scripts
(`scripts/start_windows.ps1`, `scripts/stop_windows.ps1`) are checked by hand on a Windows host.
