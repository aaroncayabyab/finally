---
phase: 04-packaging-e2e-verification
plan: 02
subsystem: infra
tags: [docker, docker-compose, powershell, packaging, testing, audit]

requires:
  - phase: 04-packaging-e2e-verification
    provides: "04-01 Dockerfile with GIT_SHA revision label, start_mac.sh/stop_mac.sh contract, .gitattributes (ps1 CRLF), SSE-aware shutdown"
provides:
  - "scripts/start_windows.ps1 and scripts/stop_windows.ps1 with the macOS scripts' contract (PKG-03 Windows half)"
  - "docker-compose.yml on the same image, container name, finally-data volume and 127.0.0.1:8000 port (PKG-04)"
  - ".env.example literal-values header (PKG-05)"
  - "README run, stop, rebuild, compose and test instructions"
  - "04-TEST-AUDIT.md: PLAN.md section 12 unit coverage with 137 verified path::name citations (TEST-01, TEST-02)"
affects: [04-03, 04-05]

actuals:
  tokens: 8355
  tasks: 3
  commits: 3
plan_head_before: 76ca31e301213c565f7fcb8ed80d9f762db462b7
plan_head_after: 1bcacc611ad3ec16e166937e02da8717bcd29bd4

tech-stack:
  added: []
  patterns:
    - "PowerShell scripts written for Windows PowerShell 5.1: [CmdletBinding()] param, $LASTEXITCODE after every native call, error action left at Continue, Push-Location/try/finally"
    - "Compose checks run only on a temporary copy with a placeholder env file, never in the repo root"

key-files:
  created:
    - scripts/start_windows.ps1
    - scripts/stop_windows.ps1
    - docker-compose.yml
    - .planning/phases/04-packaging-e2e-verification/04-TEST-AUDIT.md
  modified:
    - .env.example
    - README.md

key-decisions:
  - "Windows scripts use [CmdletBinding()] so PowerShell rejects unknown parameters; without it a plain param() script silently ignores a misspelled switch (measured in the pwsh container)"
  - "The staleness label is read with docker image inspect --format '{{json .Config.Labels}}' and ConvertFrom-Json, because Windows PowerShell 5.1 mangles the embedded double quotes an index template needs"
  - "Compose: project finally, service app, container_name and image shared with the scripts, explicit volume name, optional env_file, stop_grace_period 10s, no restart policy"

patterns-established:
  - "Overrides FINALLY_IMAGE / FINALLY_CONTAINER / FINALLY_VOLUME / FINALLY_PORT are honored identically by bash scripts, PowerShell scripts and compose"

requirements-completed: [PKG-03, PKG-04, PKG-05, TEST-01, TEST-02]

coverage:
  - id: D1
    description: "Windows start/stop scripts parse cleanly, use only 5.1 syntax, publish on 127.0.0.1 only, keep the volume"
    requirement: PKG-03
    verification:
      - kind: other
        ref: "docker run mcr.microsoft.com/powershell:lts Parser::ParseFile over both scripts -> PARSE OK"
        status: pass
      - kind: other
        ref: "04-02 Task 1 static gate -> PS GATES OK"
        status: pass
    human_judgment: true
    rationale: "No Windows host is available to the agent; running the scripts against Docker Desktop on Windows is the human check in 04-05"
  - id: D2
    description: "docker-compose.yml resolves to volume finally-data, 127.0.0.1:8000->8000, mount at /app/db, container/image finally, 10s grace, works without .env and wires .env when present"
    requirement: PKG-04
    verification:
      - kind: other
        ref: "docker compose config --format json on a temp copy, with and without a placeholder env file -> COMPOSE OK"
        status: pass
    human_judgment: false
  - id: D3
    description: ".env.example keeps its three variable lines and gains the no-quotes / no-inline-comments header; README documents run, stop, rebuild, compose and tests"
    requirement: PKG-05
    verification:
      - kind: other
        ref: "04-02 Task 2 docs gate -> DOCS OK"
        status: pass
    human_judgment: false
  - id: D4
    description: "Every PLAN.md section 12 unit bullet and edge row cites a named, existing, passing test"
    requirement: TEST-01
    verification:
      - kind: other
        ref: "04-02 Task 3 citation check: 137 citations, 0 missing"
        status: pass
      - kind: unit
        ref: "cd backend && pytest -q tests (506 passed); ruff check and format clean"
        status: pass
      - kind: unit
        ref: "npm --prefix frontend test (583 passed, 1 perf spike skipped); lint and typecheck clean"
        status: pass
    human_judgment: false

duration: 6min
completed: 2026-12-16
status: complete
---

# Phase 4 Plan 02: Windows scripts, compose, env docs and unit-test audit Summary

**PowerShell 5.1-safe start/stop scripts and a docker-compose.yml that share the macOS scripts' container name, finally-data volume and 127.0.0.1:8000 port, plus a PLAN.md section 12 audit backing TEST-01/TEST-02 with 137 verified test citations**

## Performance

- **Duration:** about 6 min
- **Started:** 2026-12-16T16:08:13Z
- **Completed:** 2026-12-16T16:14:00Z
- **Tasks:** 3
- **Files modified:** 6

## Accomplishments
- `scripts/start_windows.ps1` follows the same steps as `start_mac.sh`: docker present and running, `.env` from `.env.example` only when missing, build when `-Build` or the image is missing (with `GIT_SHA`), staleness warning, "already running" check, `docker run` on `127.0.0.1:${Port}:8000` with `--env-file .env --stop-timeout 10`, 60 s health wait with logs on failure, URL, optional browser. It does not change the caller's directory.
- `scripts/stop_windows.ps1` runs `stop -t 10` then `rm`, keeps the volume, and prints "FinAlly is not running." when there is nothing to stop
- `docker-compose.yml` resolves (checked on a temp copy) to volume `finally-data` (never `finally_finally-data`), `127.0.0.1:8000->8000`, container and image `finally`, 10 s grace, and an optional `.env`
- `.env.example` header and README tell users that values take no quotes and no inline comments. README also has the complete-status note, `--build`/`--no-open`, the Windows execution-policy command, the compose start and stop commands, and the exact backend, frontend and E2E test commands.
- `04-TEST-AUDIT.md` covers 19 backend rows, 5 frontend rows and 24 edge rows. No gaps were found.

## Task Commits

1. **Task 1: Windows start and stop scripts** - `f8bc0e7` (feat)
2. **Task 2: docker-compose.yml, .env.example note, README** - `fff1621` (feat)
3. **Task 3: PLAN.md section 12 unit coverage audit** - `1bcacc6` (docs)

## Files Created/Modified
- `scripts/start_windows.ps1` - Windows start script with the macOS contract
- `scripts/stop_windows.ps1` - Windows stop script that keeps the volume
- `docker-compose.yml` - optional compose wrapper using the same container, volume and port
- `.env.example` - two-line header about literal values
- `README.md` - status, quick start, compose, configuration note, testing commands
- `.planning/phases/04-packaging-e2e-verification/04-TEST-AUDIT.md` - section 12 coverage audit with gate results

## Decisions Made
- I added `[CmdletBinding()]` to both scripts. Without it, PowerShell passes unknown arguments into `$args`, so `-Bogus` was silently accepted. With it, the call fails with `NamedParameterNotFound`. Both results were observed in the pwsh container.
- The staleness label is read as JSON (`{{json .Config.Labels}}` plus `ConvertFrom-Json`). This avoids Windows PowerShell 5.1 stripping the quotes inside a Go `index` template.
- Errors go to stderr through `[Console]::Error.WriteLine` instead of `Write-Error`. With the error action at Continue, `Write-Error` would print a noisy error record.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Unknown parameters were silently accepted by the PowerShell scripts**
- **Found during:** Task 1
- **Issue:** The plan assumed "PowerShell itself rejects unknown parameters". That holds only for advanced scripts. A plain `param()` block put `-Bogus` into `$args`, and the script ran normally.
- **Fix:** Added `[CmdletBinding()]` before `param(...)` in both scripts
- **Files modified:** scripts/start_windows.ps1, scripts/stop_windows.ps1
- **Verification:** In the pwsh container, `-Bogus` now raises `NamedParameterNotFound` for both scripts. `-Help` still exits 0, and the caller's directory is restored after `exit 1`.
- **Committed in:** f8bc0e7

**2. [Rule 3 - Blocking] Compose verify run as separate steps instead of one `bash -c` script**
- **Found during:** Task 2
- **Issue:** The orchestrator noted that a safety check blocks `bash -c` scripts containing `rm`, and the plan's verify used `bash -c` with an `rm -rf` trap
- **Fix:** Ran the same steps directly against the same temp copy: config without an env file, config with a placeholder `OPENAI_API_KEY=sk-placeholder-not-real`, and the identical Python assertions, which printed COMPOSE OK. The temp directory was then removed after its path was checked. No compose command ran in the repo root, and the repo `.env` was never read.
- **Files modified:** none
- **Committed in:** n/a (verification only)

**3. [Rule 3 - Blocking] Worktree had no frontend node_modules**
- **Found during:** Task 3
- **Issue:** `npm --prefix frontend test` needs dependencies, and the sandbox cannot write to `~/.npm`
- **Fix:** `npm ci --cache "$TMPDIR/npm-cache"` from the committed lockfile. No new packages were added. `node_modules` is gitignored.
- **Files modified:** none tracked

---

**Total deviations:** 3 (1 bug fix, 2 blocking-environment workarounds)
**Impact on plan:** The `CmdletBinding` fix makes the scripts behave as the plan intended. The other two change how verification ran, not what was verified.

## Issues Encountered
- `pwsh` is not installed on the host. Both the parse check and a smoke run (`-Help`, the docker-missing path, unknown parameters) ran in `mcr.microsoft.com/powershell:lts` with `--network none` and a read-only mount of `scripts/` only. The scripts were not run against a real Docker daemon on Windows. That is the human check in 04-05.
- The README documents `npm --prefix test ...` commands for the E2E suite that sibling plan 04-03 creates in the same wave. `test/` does not exist in this worktree.

## User Setup Required
None. No external service configuration is required.

## Next Phase Readiness
- Packaging surface is complete for macOS/Linux (04-01), Windows and compose. Plan 04-05 should run the Windows scripts on a real Windows host and append the final full-gate results to `04-TEST-AUDIT.md`.
- The user's `finally-data` volume was confirmed present after all work (`docker volume inspect finally-data`). Nothing touched the user's container, image or volume.

## Self-Check: PASSED
- FOUND: scripts/start_windows.ps1, scripts/stop_windows.ps1, docker-compose.yml, .planning/phases/04-packaging-e2e-verification/04-TEST-AUDIT.md
- FOUND commits: f8bc0e7, fff1621, 1bcacc6
- PARSE OK, PS GATES OK, COMPOSE OK, DOCS OK; citation check 137/0; pytest 506 passed; Vitest 583 passed; lint and typecheck clean

---
*Phase: 04-packaging-e2e-verification*
*Completed: 2026-12-16*
