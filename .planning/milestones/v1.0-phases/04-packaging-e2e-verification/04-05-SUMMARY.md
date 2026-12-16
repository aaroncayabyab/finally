---
phase: 04-packaging-e2e-verification
plan: 05
subsystem: testing
tags: [playwright, docker, docker-compose, packaging, e2e, pytest, vitest]

requires:
  - phase: 04-packaging-e2e-verification (04-02)
    provides: "04-TEST-AUDIT.md unit-test audit and gate baseline"
  - phase: 04-packaging-e2e-verification (04-04)
    provides: "Green 33-test e2e + nokey suite on the 04-03 harness"
provides:
  - "Opt-in Playwright packaging project (8 tests) proving PKG-01 to PKG-04 against throwaway finally-e2e-* resources"
  - "test/support/packaging.ts: temp layouts, script and compose runners with explicit FINALLY_* env, guarded cleanup"
  - "test/README.md describing suites, commands, resources, safety rules and env vars"
  - "Final gate results for every suite recorded in 04-TEST-AUDIT.md (TEST-04)"
affects: [phase-04-verification, milestone-audit]

actuals:
  tokens: 8377
  tasks: 2
  commits: 2
plan_head_before: e097449466d8cb4041f239120242aab4e24f2e8c
plan_head_after: c199d4b556f8c3a65643dff468ac85a87785e9a5

tech-stack:
  added: []
  patterns:
    - "Scripts and compose run only from fs.mkdtemp copies of the repo layout, with every FINALLY_* variable reset to explicit throwaway values"
    - "Every removal goes through assertThrowaway (containers, volumes) or an exact-tag check (finally:e2e-persist); overrides are checked before any script or compose run"
    - "SSE client in Node: read until the first data event (the stream opens with a retry: line), then time docker stop"

key-files:
  created:
    - test/support/packaging.ts
    - test/packaging/image.spec.ts
    - test/packaging/persistence.spec.ts
    - test/packaging/scripts.spec.ts
    - test/packaging/compose.spec.ts
    - test/README.md
  modified:
    - .planning/phases/04-packaging-e2e-verification/04-TEST-AUDIT.md

key-decisions:
  - "The unknown-option check is its own test (no Docker needed), so the scripts spec has 2 tests and the packaging project 8"
  - "runScript and compose refuse to run unless FINALLY_CONTAINER and FINALLY_VOLUME are finally-e2e*, FINALLY_IMAGE is finally:e2e*, and FINALLY_PORT is not 8000"
  - "removeLayout only deletes finally-e2e-* directories directly under os.tmpdir()"

patterns-established:
  - "Packaging specs clean up leftovers with the same names before starting, and again in finally/afterEach"

requirements-completed: [TEST-03, TEST-04, PKG-01, PKG-02, PKG-03, PKG-04]

coverage:
  - id: D1
    description: "Image audit and config: no /app/.env, no build stage, export present, no node_modules/*.db/.env under /app, rich not importable; Cmd has --workers 1 and --timeout-graceful-shutdown 5; Env has FINALLY_DB_PATH, LITELLM_MODE=PRODUCTION, LITELLM_LOCAL_MODEL_COST_MAP=True; no Volumes; 8000/tcp exposed; healthcheck present; revision label equals HEAD; harness container healthy within 30 s"
    requirement: PKG-01
    verification:
      - kind: integration
        ref: "test/packaging/image.spec.ts (first three tests)"
        status: pass
    human_judgment: false
  - id: D2
    description: "docker stop -t 10 with an open SSE stream finishes in 3 s or less, exit code not 137, logs show Application shutdown complete and no graceful-timeout message"
    requirement: PKG-01
    verification:
      - kind: integration
        ref: "test/packaging/image.spec.ts#docker stop ends an open SSE stream and finishes within 3 s"
        status: pass
    human_judgment: false
  - id: D3
    description: "A position, a watchlist add and a chat exchange survive stop (under 5 s), removal, a rebuild to finally:e2e-persist and a new container on finally-e2e-persist-data"
    requirement: PKG-02
    verification:
      - kind: integration
        ref: "test/packaging/persistence.spec.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "Real start_mac.sh/stop_mac.sh from a temp git layout: .env created with mode 600, --build staleness warning, URL printed, 127.0.0.1:8004 only, volume at /app/db, StopTimeout 10, second start 'already running' keeps .env, stop keeps the volume, second stop 'not running', --bogus exits 2"
    requirement: PKG-03
    verification:
      - kind: integration
        ref: "test/packaging/scripts.spec.ts (2 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "docker compose (project finally-e2e-compose, no .env) up --no-build on 127.0.0.1:8006 with volume finally-e2e-compose-data and no project-prefixed volume; down keeps it; up again shows AAPL 1"
    requirement: PKG-04
    verification:
      - kind: integration
        ref: "test/packaging/compose.spec.ts"
        status: pass
    human_judgment: false
  - id: D6
    description: "Final gate: pytest 506 passed on Python 3.14.2 and 3.12.12, ruff check and format clean, Vitest 583 passed + 1 gated skip, eslint and tsc clean, Playwright e2e+nokey 33 passed and packaging 8 passed, no finally-e2e leftovers, finally-data intact; empty suites exit non-zero (pytest 5, Vitest 1, Playwright 1)"
    requirement: TEST-04
    verification:
      - kind: other
        ref: "04-TEST-AUDIT.md Final gate section; E2E GATE OK, STATIC GATE OK, PACKAGING OK, PACKAGING GATES OK printed"
        status: pass
    human_judgment: false
  - id: D7
    description: "Windows start/stop scripts on a real Windows host"
    requirement: PKG-03
    verification: []
    human_judgment: true
    rationale: "No Windows host or PowerShell 5.1 available to the agent; only parsing was automated"
  - id: D8
    description: "start_mac.sh --build, stop_mac.sh and docker compose against the user's own finally-data account with the real .env and model"
    requirement: PKG-02
    verification: []
    human_judgment: true
    rationale: "The agent must not read .env, spend OpenAI credit or touch the user's container or volume"
  - id: D9
    description: "Visual polish of the packaged app at 1440 px or wider (flashes, sparklines, charts, heatmap, connection dot)"
    verification: []
    human_judgment: true
    rationale: "Visual polish in the packaged build is a judgment call"

duration: 8min
completed: 2026-12-16
status: complete
---

# Phase 4 Plan 05: Packaging Specs and Final Gate Summary

**An opt-in Playwright `packaging` project (8 tests) now runs the real image, the real `start_mac.sh`/`stop_mac.sh` and the real `docker-compose.yml` against throwaway `finally-e2e-*` containers, volumes and an extra tag, and proves PKG-01 to PKG-04. Every suite in the repo then passed together (TEST-04), and the results are recorded in `04-TEST-AUDIT.md`.**

## Performance

- **Duration:** about 8 min
- **Started:** 2026-12-16T16:31:38Z
- **Completed:** 2026-12-16T16:39:30Z
- **Tasks:** 2
- **Files modified:** 7 (6 new, 1 changed)

## Accomplishments
- `test/support/packaging.ts`: `tempLayout` (a mkdtemp copy, execute bit kept, optional `git init` plus an empty commit), `runScript` and `compose` (explicit environment, all `FINALLY_*` reset, and overrides checked against throwaway names and port 8000), `removeContainer`/`removeVolume` behind `assertThrowaway`, `removeImage` limited to `finally:e2e-persist`, and `apiAt(port)`.
- `image.spec.ts` (4 tests): the image audit, the image config and HEAD label, the harness container reaching `healthy`, and `docker stop` with a live SSE reader finishing in about 1 s with "Application shutdown complete".
- `persistence.spec.ts`: PYPL, 1 AAPL and a `hello` chat exchange survive stop (under 5 s), `docker rm`, a rebuild to `finally:e2e-persist` and a new container on the same volume.
- `scripts.spec.ts` (2 tests): the scripts run from a temporary git layout. They create `.env` with mode 600, print the stale-image `--build` warning, publish only on `127.0.0.1:8004`, mount the volume at `/app/db` with StopTimeout 10, and are idempotent on start and stop. They keep `.env` and the volume, and `--bogus` exits 2.
- `compose.spec.ts`: from a copy with no `.env`, `up --no-build` publishes on `127.0.0.1:8006` with the volume named exactly `finally-e2e-compose-data` and no `finally-e2e-compose_*` volume. `down` keeps the volume, and a second `up` shows AAPL quantity 1.
- Final gate, all green. Backend pytest: 506 passed on 3.14.2 and on 3.12.12. ruff check and format: clean. Vitest: 583 passed plus 1 gated skip. eslint and tsc: clean. Playwright: 33 e2e and nokey tests and 8 packaging tests passed. No leftovers remain, and `finally-data` is intact.

## Task Commits

1. **Task 1: Packaging specs for the image, persistence, the macOS/Linux scripts and compose**: `ef06360` (test)
2. **Task 2: Final gate across every suite, test/README.md, and recorded results**: `c199d4b` (docs)

## Files Created/Modified
- `test/support/packaging.ts`: packaging helpers and guarded cleanup
- `test/packaging/image.spec.ts`: PKG-01 image audit, config, health and stop timing
- `test/packaging/persistence.spec.ts`: PKG-02 persistence across rebuild
- `test/packaging/scripts.spec.ts`: PKG-03 macOS/Linux scripts
- `test/packaging/compose.spec.ts`: PKG-04 compose parity
- `test/README.md`: suite map, commands, resources, safety rules, env vars
- `.planning/phases/04-packaging-e2e-verification/04-TEST-AUDIT.md`: "Final gate" section appended

## Decisions Made
- The unknown-option check became its own test because it needs no Docker. The packaging project therefore has 8 tests, more than the 6 the plan asks for.
- `runScript`/`compose` check their own overrides (finally-e2e* names, a finally:e2e* image, not port 8000) before running anything. This adds to the T-04-20 and T-04-22 mitigations.
- `removeLayout` deletes only `finally-e2e-*` directories directly under `os.tmpdir()`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The SSE stream's first chunk is the `retry:` line, not a data event**
- **Found during:** Task 1, first packaging run
- **Issue:** The stop-timing test read one chunk and expected `data: `. The stream opens with `retry: 2000` in its own chunk.
- **Fix:** Read until the accumulated text holds a data event, then assert `data: {"prices":`.
- **Files modified:** test/packaging/image.spec.ts
- **Verification:** All 8 packaging tests passed on three separate runs.
- **Committed in:** ef06360

**2. [Rule 3 - Blocking] Python 3.12 environment path under the disabled sandbox**
- **Found during:** Task 2
- **Issue:** The plan's command uses `$TMPDIR/finally-py312`. `$TMPDIR` differs inside and outside the sandbox, and the env was created inside it (where network access to PyPI is allowed) but has to run outside it (where port binding is allowed).
- **Fix:** Created the env sandboxed with `uv run --locked --python 3.12`, then ran pytest outside the sandbox with the same absolute `UV_PROJECT_ENVIRONMENT` and `UV_OFFLINE=1`. The command is otherwise the same, and `backend/uv.lock` is unchanged.
- **Verification:** 506 passed on Python 3.12.12.

---

**Total deviations:** 2 auto-fixed (1 bug, 1 environment blocker)
**Impact on plan:** None on scope. No production code changed.

## Issues Encountered
- Docker, local port binding and the backend shutdown subprocess test need the sandbox off. All Playwright runs, both backend pytest runs and the docker inspections ran that way. Dependency installs ran sandboxed with only the registry hosts allowed: `npm ci` from committed locks, and `uv sync --locked`.

## Verification
- PACKAGING OK, PACKAGING GATES OK, E2E GATE OK and STATIC GATE OK were all printed.
- Acceptance greps: `already running` 1, `0o600|0o777` 1, `finally-e2e-persist-data` 2, `no-build` 2, `assertThrowaway` 5, `Final gate` 1, `E2E_SKIP_BUILD` 1.
- The empty-suite edge was checked directly. pytest on an empty directory exits 5. `vitest run` with a filter that matches nothing exits 1. Playwright `--grep` with no match exits 1 ("No tests found").
- User resources: no command named the `finally` container, the `finally-data` volume or the `finally:latest` image. Nothing was pruned, and the repo `.env` was never read. Afterwards `docker volume inspect finally-data` still succeeds.

## Human checks for end-of-phase verification (`/gsd-verify-work`)
1. **Windows scripts:** on Windows with Docker Desktop, run `powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1` twice, then `stop_windows.ps1` twice, then start again. Expected: `.env` is created, the image builds, http://localhost:8000 opens on a working app, and the second start reports already running. The first stop says the data is kept and the second says not running. `finally-data` is still listed, the trade survives the restart, and `docker port finally` shows 127.0.0.1:8000.
2. **The user's own data:** on this Mac with the real `.env`, run `scripts/start_mac.sh --build`, use the app, send one chat message, then run `scripts/stop_mac.sh`, `docker compose up -d`, check the app, and `docker compose down`. Expected: no staleness warning after the rebuild, and the existing account (VOO and VTI on the watchlist, earlier trades) is upgraded in place. Chat answers through the real model, compose shows the same account on 127.0.0.1:8000, and `finally-data` remains afterwards.
3. **Visual polish:** at 1440 px or wider, watch the packaged app for a minute and make a trade. Expected: the dark terminal look, fading green and red flashes, sparklines that fill in, a responsive main chart, the heatmap and P&L chart updating after the trade, and a green connection dot.

## User Setup Required
None.

## Next Phase Readiness
- Phase 4 automated work is complete. Only the three human checks above remain for end-of-phase verification.

---
*Phase: 04-packaging-e2e-verification*
*Completed: 2026-12-16*

## Self-Check: PASSED
