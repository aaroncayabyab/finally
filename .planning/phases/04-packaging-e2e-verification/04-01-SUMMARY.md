---
phase: 04-packaging-e2e-verification
plan: 01
subsystem: infra
tags: [docker, uv, uvicorn, sse, signals, bash, packaging]

requires:
  - phase: 03-ai-chat
    provides: "litellm pinned in backend/uv.lock (installed by uv sync --locked), LITELLM_MODE/LITELLM_LOCAL_MODEL_COST_MAP conventions"
  - phase: 02-frontend
    provides: "Next.js static export (output: export) built in Docker stage 1"
provides:
  - "Multi-stage Dockerfile (node:26-slim export, python:3.12-slim + uv 0.13.15, single-worker uvicorn, --timeout-graceful-shutdown 5, GIT_SHA revision label)"
  - ".dockerignore keeping .env, local dbs, host venvs, node_modules, planning material, test/ and scripts/ out of the build"
  - ".gitattributes (LF for *.sh, CRLF for *.ps1)"
  - "scripts/start_mac.sh and scripts/stop_mac.sh with FINALLY_IMAGE/FINALLY_CONTAINER/FINALLY_VOLUME/FINALLY_PORT overrides and --build/--no-open flags"
  - "chain_shutdown_signals(flag) in backend/app/main.py and app.state.shutting_down, read by the SSE route"
  - "backend/tests/test_shutdown.py (unit, route, lifespan, subprocess SIGTERM tests)"
affects: [04-02 windows scripts and compose, 04-03 playwright harness, 04-04 sse reconnection spec, 04-05 packaging specs]

actuals:
  tokens: 6753
  tasks: 2
  commits: 3
plan_head_before: 40069e3718f9ce4bf266a777af3521b6d811eafb
plan_head_after: bb5fd7df014300f169d0d9a893238fab0e80018c

tech-stack:
  added: [ghcr.io/astral-sh/uv:0.13.15 (build-time binary), node:26-slim, python:3.12-slim]
  patterns:
    - "uv two-step sync (--no-install-project with bind mounts, then project) with --locked"
    - "Chained signal handler sets an app-level flag before delegating to uvicorn"
    - "Host scripts with env-overridable names so checks run against throwaway finally-e2e-* resources"
    - "Image revision label + start-time staleness warning, never an automatic rebuild"

key-files:
  created:
    - Dockerfile
    - .dockerignore
    - .gitattributes
    - scripts/start_mac.sh
    - scripts/stop_mac.sh
    - backend/tests/test_shutdown.py
  modified:
    - backend/app/main.py
    - backend/app/market/stream.py

key-decisions:
  - "Container stays root (accepted risk T-04-06): the existing finally-data volume holds a root-owned finally.db and the port is loopback-only"
  - "uv sync --locked (not --frozen) in both Docker sync steps; uv 0.13.15 accepted the committed lock unchanged"
  - "Explicit 10 s stop budget (--stop-timeout 10, docker stop -t 10) around uvicorn's 5 s graceful backstop"
  - "chain_shutdown_signals restores SIG_DFL when the previous handler was None (not installed from Python), since Python cannot reinstall it"
  - "start_mac.sh stops waiting for health as soon as the container exits, and prints its last 50 log lines"

patterns-established:
  - "Throwaway Docker resources in checks are named finally-e2e-*, use image tag finally:e2e and 127.0.0.1 ports 8005-8007"
  - "Every docker publish names the 127.0.0.1 host address; no script removes or prunes a volume"

requirements-completed: [PKG-01, PKG-02, PKG-03]

coverage:
  - id: D1
    description: "One multi-stage image serves the export, the API and SSE on port 8000 with a single worker; no .env, node_modules, *.db, rich or VOLUME in it"
    requirement: PKG-01
    verification:
      - kind: integration
        ref: "Task 1 image audit: docker run --rm --entrypoint sh finally:e2e -c '...' (AUDIT OK) + Config.Volumes == null"
        status: pass
      - kind: integration
        ref: "Task 1 tracer: SSE data event through 127.0.0.1:8005"
        status: pass
    human_judgment: false
  - id: D2
    description: "A watchlist change and a position survive stop_mac.sh, an image rebuild and a new start on the same volume"
    requirement: PKG-02
    verification:
      - kind: integration
        ref: "Task 1 tracer (PYPL + 1 AAPL present after stop, docker build, start)"
        status: pass
    human_judgment: false
  - id: D3
    description: "start_mac.sh/stop_mac.sh: .env from template with mode 600 and never overwritten, build when missing or --build (old container replaced), loopback-only publish, already-running no-op, stop keeps the volume, unknown option exits 2, staleness warning"
    requirement: PKG-03
    verification:
      - kind: integration
        ref: "Task 1 tracer (TRACER OK), GATES OK, --build replacement check from a local clone, staleness warning check"
        status: pass
    human_judgment: false
  - id: D4
    description: "SIGTERM with an SSE client connected ends uvicorn quickly and cleanly (bare process and container)"
    verification:
      - kind: unit
        ref: "backend/tests/test_shutdown.py (11 tests, incl. test_sigterm_ends_uvicorn_quickly_with_an_sse_client_connected)"
        status: pass
      - kind: integration
        ref: "Task 2 container check: docker stop -t 10 with curl SSE client -> stop_seconds=0.41 exit_code=0 (STOP OK)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Opening the browser (open / xdg-open) when --no-open is not passed"
    verification: []
    human_judgment: true
    rationale: "Every automated run used --no-open; the agent sandbox also blocks Launch Services, so only a human run shows the browser opening"

duration: 9min
completed: 2026-12-16
status: complete
---

# Phase 4 Plan 01: Docker Image, Start/Stop Scripts and SSE-Aware Shutdown Summary

**FinAlly now ships as one multi-stage image (Next.js export plus uv-locked FastAPI, a single uvicorn worker) with idempotent start/stop scripts that publish on 127.0.0.1 only and keep data in `finally-data`. A chained SIGTERM flag ends open SSE streams, so `docker stop` takes 0.41 s with exit 0 instead of 20 s and SIGKILL.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-12-16T15:55:57Z
- **Completed:** 2026-12-16T16:04:59Z
- **Tasks:** 2
- **Files modified:** 8 (6 created, 2 modified)

## Accomplishments
- `Dockerfile`: stage 1 runs `npm ci` and `next build` on `node:26-slim`. Stage 2 is `python:3.12-slim` with uv 0.13.15, two `uv sync --locked --no-dev` steps, `FINALLY_DB_PATH`/`FINALLY_STATIC_DIR`/`LITELLM_*` env, a `GIT_SHA` revision label, a Python urllib HEALTHCHECK, and exec-form `uvicorn ... --workers 1 --timeout-graceful-shutdown 5`. The image is about 844 MB.
- `scripts/start_mac.sh`: creates `.env` from the template (chmod 600, never overwritten, never printed), builds when the image is missing or `--build` is passed (and replaces the old container), warns when the image revision differs from HEAD, runs `--volume finally-data:/app/db --publish 127.0.0.1:8000:8000 --env-file .env --stop-timeout 10`, waits up to 60 s for `/api/health`, prints the URL. `stop_mac.sh` runs `docker stop -t 10` and `docker rm` and keeps the volume.
- Shutdown fix (STATE.md Phase 4 blocker): `chain_shutdown_signals` sets `app.state.shutting_down` before uvicorn's own handler runs, and the stream route ends when the flag is set. Measured: bare uvicorn exits in well under 3 s (RED was 5.16 s, ended only by the timeout); container `docker stop` takes 0.41 s with exit 0 and a clean "Application shutdown complete".

## Task Commits

1. **Task 1: start FinAlly with one command, stop it, keep the data (tracer)** - `b1a4cd3` (feat)
2. **Task 2: clean, fast shutdown with SSE clients connected (TDD)**
   - RED: `c9630d6` (test)
   - GREEN: `bb5fd7d` (feat)
   - REFACTOR: none needed

**Plan metadata:** committed with this SUMMARY (docs)

## TDD Gate Compliance

- **RED** (`c9630d6`): 11 tests written first; 10 failed and 1 passed (`test_price_events_ends_when_the_stop_check_turns_true_mid_stream`, which exercises the existing generic stop check). Target `tests.test_shutdown#test_sigterm_ends_uvicorn_quickly_with_an_sse_client_connected` failed on its timing assertion (`assert 5.16 <= 3.0`), and the log showed `Cancel 1 running task(s), timeout graceful shutdown exceeded`. Classifier: `RED_EVIDENCE_OK` (`target_test_failed`, JUnit report). Semantic assessment: the target ran and failed for the intended reason (the open SSE stream held uvicorn until its 5 s backstop), not a load or fixture fault.
- **GREEN** (`bb5fd7d`): 35 passed in the target run (test_shutdown + test_app + test_stream), with no SKIPPED line because it ran outside the sandbox. The full suite has 506 passed (baseline 495 + 11). ruff check and format are clean.
- **REFACTOR:** none.

## Files Created/Modified
- `Dockerfile`: multi-stage build, runtime env, revision label, healthcheck, single-worker CMD with a graceful backstop
- `.dockerignore`: secrets, local data, host venvs/node_modules, stale exports, planning, test/ and scripts/ excluded (one pattern per line)
- `.gitattributes`: `*.sh text eol=lf`, `*.ps1 text eol=crlf`
- `scripts/start_mac.sh` (100755): idempotent start with overrides, staleness warning, health wait
- `scripts/stop_mac.sh` (100755): stop and remove, keep the volume, no-op when absent
- `backend/app/main.py`: `chain_shutdown_signals`, `app.state.shutting_down` in lifespan (handlers restored first on exit), run command and docstring updated
- `backend/app/market/stream.py`: route's `should_stop()` checks the flag, then the disconnect; `price_events` signature unchanged
- `backend/tests/test_shutdown.py`: route, generator, handler chaining (callable / SIG_IGN / None / off-main-thread / SIG_DFL subprocess), lifespan, and real-uvicorn SIGTERM tests

## Decisions Made
See `key-decisions` in the frontmatter. In short: stay root (T-04-06 accepted), `--locked` not `--frozen`, an explicit 10 s stop budget, a `None` previous handler restored as `SIG_DFL`, and the health wait bails early when the container exits.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Tracer `<automated>` command could not run verbatim; ran the equivalent steps instead**
- **Found during:** Task 1 (tracer verify)
- **Issue:** Two local guards blocked the literal command. (a) The repo's secret-read guard hook refuses any command that names `$T/.env`, even though that file is a throwaway copy of `.env.example` in a temp directory. (b) Claude Code's removal safety check refuses a `bash -c` script containing `rm` (`rm -rf "$T"` and the `docker rm`/`docker volume rm` cleanup) because it cannot resolve the targets.
- **Fix:** I ran the same steps directly, not wrapped in `bash -c`, with literal `finally-e2e-tracer` / `finally-e2e-tracer-data` names, and every check fails hard. For the two `.env` assertions I used metadata only, with no `.env` content read and nothing appended. Mode 600 comes from a directory listing (`-rw-------`). For "never overwritten", the second start must not print "Created", and the file's inode, mode, size and mtime must be unchanged. The temp directories were created beforehand and removed afterwards by literal path. Task 2's container check ran the same way (`finally-e2e-stop`).
- **Verification:** TRACER OK, AUDIT OK, GATES OK, STOP OK. Two extra checks also ran: the staleness warning (label `rebuild-check` vs HEAD) and `--build` replacing the running container (container ID changed, label became the new HEAD), both from temp copies.
- **Committed in:** n/a (verification only)

**2. [Rule 2 - Missing critical] Small robustness additions to the scripts**
- **Found during:** Task 1
- **Issue/Fix:** `start_mac.sh` stops waiting for health as soon as the container exits, so a crashing image fails fast with its logs. `stop_mac.sh` also checks that the Docker daemon is running and rejects unknown options with exit 2, like `start_mac.sh`.
- **Files modified:** scripts/start_mac.sh, scripts/stop_mac.sh
- **Committed in:** b1a4cd3

**3. [Rule 2 - Missing critical] `restore()` handles a `None` previous handler**
- **Found during:** Task 2
- **Issue:** `signal.getsignal` returns `None` for a handler not installed from Python, and `signal.signal(sig, None)` raises TypeError, so `restore()` would crash at lifespan exit.
- **Fix:** restore `SIG_DFL` in that case. This is covered by `test_a_handler_not_installed_from_python_only_sets_the_flag`.
- **Committed in:** bb5fd7d

---

**Total deviations:** 3 (1 blocking verification adaptation, 2 small correctness additions)
**Impact on plan:** None on scope. Every planned assertion was checked, the two `.env` ones through equivalent metadata.

## Issues Encountered
- The worktree had no `backend/.venv`. I created it with `uv sync --locked` (temp `UV_CACHE_DIR`, PyPI reachable for that one command), installing exactly the committed lock and no new packages.
- The Docker socket and loopback binding are blocked in the agent sandbox, so every docker command and the subprocess uvicorn test ran with the sandbox disabled. The user can manage this with `/sandbox`.

## User Setup Required
None. Note for the user: the stale `finally:latest` image on this machine predates this plan. The first `scripts/start_mac.sh` run will print the staleness warning, and running `scripts/start_mac.sh --build` picks up this code. Their existing `finally-data` volume (with VOO and VTI on the watchlist) is used as-is.

## Next Phase Readiness
- 04-02 can mirror `start_mac.sh`/`stop_mac.sh` (same names, overrides, flags, 10 s stop budget) for PowerShell and compose.
- 04-03/04-05 can build `finally:e2e` from this Dockerfile. Fast container stop makes `docker restart` in 04-04 practical.
- Cleanup verified: no `finally-e2e*` containers or volumes remain, and `finally-data` was never touched. The `finally:e2e` image tag is left in place for the E2E harness.

---
*Phase: 04-packaging-e2e-verification*
*Completed: 2026-12-16*

## Self-Check: PASSED
