---
phase: 04-packaging-e2e-verification
verified: 2026-12-16T17:05:00Z
status: human_needed
score: 13/13 must-haves verified
covered_files:
  - .dockerignore
  - .env.example
  - .gitattributes
  - .planning/phases/04-packaging-e2e-verification/04-01-PLAN.md
  - .planning/phases/04-packaging-e2e-verification/04-01-SUMMARY.md
  - .planning/phases/04-packaging-e2e-verification/04-02-PLAN.md
  - .planning/phases/04-packaging-e2e-verification/04-02-SUMMARY.md
  - .planning/phases/04-packaging-e2e-verification/04-03-PLAN.md
  - .planning/phases/04-packaging-e2e-verification/04-03-SUMMARY.md
  - .planning/phases/04-packaging-e2e-verification/04-04-PLAN.md
  - .planning/phases/04-packaging-e2e-verification/04-04-SUMMARY.md
  - .planning/phases/04-packaging-e2e-verification/04-05-PLAN.md
  - .planning/phases/04-packaging-e2e-verification/04-05-SUMMARY.md
  - Dockerfile
  - README.md
  - backend/app/main.py
  - backend/app/market/stream.py
  - backend/tests/test_shutdown.py
  - docker-compose.yml
  - scripts/start_mac.sh
  - scripts/start_windows.ps1
  - scripts/stop_mac.sh
  - scripts/stop_windows.ps1
  - test/README.md
  - test/e2e/chat.spec.ts
  - test/e2e/fresh-start.spec.ts
  - test/e2e/portfolio-viz.spec.ts
  - test/e2e/reset.spec.ts
  - test/e2e/sse.spec.ts
  - test/e2e/trading.spec.ts
  - test/e2e/watchlist.spec.ts
  - test/global-setup.ts
  - test/global-teardown.ts
  - test/nokey/chat-unavailable.spec.ts
  - test/package-lock.json
  - test/package.json
  - test/packaging/compose.spec.ts
  - test/packaging/image.spec.ts
  - test/packaging/persistence.spec.ts
  - test/packaging/scripts.spec.ts
  - test/playwright.config.ts
  - test/support/helpers.ts
  - test/support/packaging.ts
covered_digest: "v4:sha256:485b09a46724cd4a2f6ced425812e266d9ebde53d1d4c29f6eba12a80b3af70d"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Windows scripts on a real Windows host with Docker Desktop and Windows PowerShell 5.1"
    expected: "Run `powershell -ExecutionPolicy Bypass -File .\\scripts\\start_windows.ps1` twice, then `stop_windows.ps1` twice, then start again. .env is created, the image builds, http://localhost:8000 serves a working app, the second start prints 'already running', the first stop says the data is kept and the second says 'not running', `finally-data` is still listed, a trade made before the stop survives, and `docker port finally` shows 127.0.0.1:8000."
    why_human: "No Windows host or PowerShell is available to the verifier or the executors. Only static review was done (no `&&`, `||` or `??`, CRLF endings, parameter binding by inspection). The scripts have never been run."
  - test: "start_mac.sh --build, stop_mac.sh and docker compose against the user's own .env and finally-data account"
    expected: "`scripts/start_mac.sh --build` builds with no staleness warning afterwards and starts. The existing account (earlier trades, VOO/VTI on the watchlist) is upgraded in place. One real chat message is answered by the live model. `scripts/stop_mac.sh`, then `docker compose up -d` shows the same account on 127.0.0.1:8000, then `docker compose down` leaves `finally-data` in place."
    why_human: "Needs the real .env and OpenAI key, spends credit and touches the user's real container and volume. The build path inside start_mac.sh (`--build` or image missing) is also never exercised by the automated packaging specs, because they pre-build `finally:e2e`."
  - test: "Visual polish of the packaged app at 1440 px or wider"
    expected: "Dark modern-fintech look, fading green and red price flashes, sparklines that fill in, a responsive main chart, heatmap and P&L chart updating after a trade, and a green connection dot."
    why_human: "Visual quality is a judgment call that no assertion captures."
  - test: "Re-run the Docker-backed suites once on the merged tree: `npm --prefix test test` and `npm --prefix test run test:packaging`"
    expected: "33 passed (30 e2e + 3 nokey) and 8 passed (packaging), no finally-e2e leftovers, finally-data intact."
    why_human: "The verifier was told not to run Docker or Playwright. The recorded runs (04-04-SUMMARY, 04-05-SUMMARY, 04-TEST-AUDIT Final gate) were made in executor worktrees. The merge of 04-05 changed only test/ and planning docs, so the risk is low, but the merged tree itself was not re-run."
---

# Phase 4: Packaging & E2E Verification Report

**Phase Goal:** Anyone who clones the repo can start the full app with one command, their data persists across container rebuilds, and automated suites prove every PLAN.md §12 scenario.
**Verified:** 2026-12-16T17:05:00Z
**Status:** human_needed
**Re-verification:** No, initial verification

## Goal Achievement

Verification was static plus non-Docker commands only, as instructed. No Docker, Playwright, start/stop script run or compose was executed, and the repo-root `.env` was never read. Truths whose proof is a Docker-backed spec are marked VERIFIED on three grounds: the spec exists, I read its assertions and they are substantive and not weakened (no `skip` except platform and harness guards, no fixed sleeps, no `networkidle`), and the recorded run results are internally consistent. The test counts in the summaries match what is on disk (30 e2e + 3 nokey = 33; 4 + 1 + 2 + 1 = 8 packaging). The runs themselves were not repeated. That residual is carried as human item 4.

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1: `scripts/start_mac.sh` or `start_windows.ps1` creates `.env` from `.env.example` if missing, builds if needed or with `--build`, serves on 127.0.0.1:8000 only, prints the URL, is safe to re-run, and `docker compose up` gives the same result on the same volume | VERIFIED (Windows half is static only, see human item 1) | `start_mac.sh:62-66` copies `.env.example` once with `chmod 600`, never overwrites. `:74-77` builds when the image is missing or `--build` is passed. `:104-110` runs `--publish 127.0.0.1:${PORT}:8000 --volume finally-data:/app/db --env-file .env --stop-timeout 10`. `:98-99` prints "already running" on a second run. `:135` prints the URL. `docker-compose.yml` publishes `127.0.0.1:${FINALLY_PORT:-8000}:8000`, container name `finally`, volume with explicit `name: ${FINALLY_VOLUME:-finally-data}`, `env_file` optional. `bash -n` passes on both mac scripts. The compose YAML parses and the volume name resolves to `finally-data`. `packaging/scripts.spec.ts` and `compose.spec.ts` exercise start, restart-no-op, stop, `.env` mode 600, loopback port, volume mount, StopTimeout 10 and compose volume naming. |
| 2 | SC2: trades, positions and the watchlist survive stop, removal and rebuild. Stop scripts never remove `finally-data` | VERIFIED | `persistence.spec.ts` adds PYPL, buys 1 AAPL and sends one chat message, then stops, `docker rm`s, rebuilds to `finally:e2e-persist`, starts a new container on the same volume and asserts position, watchlist and chat history. `stop_mac.sh:30-35` and `stop_windows.ps1` run only `docker stop -t 10` and `docker rm`. `grep` finds no `volume rm`, `prune` or `compose down -v` in `scripts/`, `README.md` or `docker-compose.yml`. `Dockerfile` has no `VOLUME` line. |
| 3 | SC3: without an OpenAI key everything works except chat, which shows its 503 notice. The image holds no `.env`, `node_modules` or local database | VERIFIED | `backend/app/llm/client.py:create_llm_client` returns `UnavailableLLMClient` for a blank or absent key. `nokey/chat-unavailable.spec.ts` (3 tests) checks the 503 body naming `OPENAI_API_KEY` with nothing stored, the UI notice with Send disabled, and prices streaming plus a manual buy filling, on a container started with no environment. `image.spec.ts` audit runs `test ! -e /app/.env`, no `node_modules`, `*.db` or `.env` under `/app`, `rich` not importable, export at `/app/static/index.html`. `.dockerignore` excludes `.env`, `.env.*`, `db/`, `**/*.db`, `**/node_modules`. No env file exists under `backend/` or `frontend/` today, so nothing leaks now (see WR-01 for the latent gap). |
| 4 | SC4: the Playwright suite in `test/` passes against a fresh container (no volume, `LLM_MOCK=true`, simulator) and covers fresh start, add/remove ticker, buy, sell, heatmap and P&L chart, mocked chat with an inline trade, an inline failure and history after refresh, reset, and SSE reconnection | VERIFIED (run results from executors, human item 4) | `global-setup.ts` starts `finally-e2e` with only `-e LLM_MOCK=true`, no volume, no env file, on 127.0.0.1:8001. Specs on disk: `fresh-start` 8, `watchlist` 5, `trading` 4, `portfolio-viz` 3, `chat` 6, `reset` 2, `sse` 2, `nokey` 3, which makes 33. `chat.spec.ts` covers a failed `sell AAPL` receipt with "Insufficient shares", an executed `buy AAPL`, add/remove PYPL, the default reply, loading and Send-disabled, and receipts surviving `reload`. `sse.spec.ts` has a held-route drop (reconnecting then Live, prices moving) and a real `docker restart` with a MutationObserver recording the pill states. `portfolio-viz` checks tile size by weight and fill by P&L sign. 04-04-SUMMARY records two consecutive 33/33 runs and a `--repeat-each=3` pass of the restart test, which ran and was not skipped. |
| 5 | SC5: backend pytest and frontend Vitest cover every PLAN.md §12 unit scenario, and all suites pass with clean backend lint | VERIFIED | `04-TEST-AUDIT.md` maps every §12 bullet and 25 edge rows to named tests. My citation check found 137 `path::name` citations, and every file exists and contains the name (0 missing). Independent runs on the merged tree: `backend/.venv/bin/python -m pytest -q` gives 505 passed, 1 skipped. The skip is `tests/test_shutdown.py:232`, the SIGTERM subprocess test, because binding a socket is blocked in my sandbox. The orchestrator's unsandboxed run reported 506 passed. `ruff check app tests` is clean and `ruff format --check` shows 80 files formatted. `vitest run` gives 583 passed, 1 skipped (the intentional `FINALLY_PERF` spike). The orchestrator reports `tsc --noEmit` and `eslint` clean. |
| 6 | `docker stop` with an SSE client connected finishes in 3 s or less, exit 0 or 143, logs "Application shutdown complete", no graceful-timeout line | VERIFIED (unit tests run by me; the container-level timing is from `image.spec.ts`, human item 4) | `main.py:chain_shutdown_signals` sets a `threading.Event` on SIGINT and SIGTERM, then chains the previous handler (uvicorn's). `lifespan` stores it in `app.state.shutting_down` and restores handlers in `finally`. `stream.py:should_stop` ends the generator when the flag is set. `tests/test_shutdown.py` has 10 passing tests here (flag chaining, ignored signals, off-main-thread, lifespan restore, mid-stream end). The 11th, the real uvicorn SIGTERM subprocess, was skipped by the sandbox. `Dockerfile` CMD is exec form: `--workers 1 --timeout-graceful-shutdown 5`. `image.spec.ts` asserts stop under 3000 ms with the log line. |
| 7 | Windows scripts have the same behavior and parse under Windows PowerShell 5.1 syntax | VERIFIED statically only (human item 1) | `start_windows.ps1` and `stop_windows.ps1` mirror the mac scripts: the same `FINALLY_*` overrides, `127.0.0.1:${Port}:8000`, `--stop-timeout 10`, health wait, "already running", no `&&`, `||` or `??` (grep clean), `[CmdletBinding()]` and `$LASTEXITCODE` checks. Files are CRLF per `.gitattributes`. `pwsh` is not installed, so they were never parsed or run by a PowerShell. |
| 8 | A stale image prints a one-line `--build` warning and is never rebuilt automatically | VERIFIED | `start_mac.sh:80-89` compares the `org.opencontainers.image.revision` label with `git rev-parse HEAD`, warns to stderr and does nothing else. The Dockerfile sets the label from `GIT_SHA`. `scripts.spec.ts` asserts `stderr` contains `--build`. |
| 9 | Prohibition: nothing is published off 127.0.0.1, and no script or doc removes or prunes the user's volume or overwrites `.env` | VERIFIED | Every publish in `start_mac.sh`, `start_windows.ps1`, `docker-compose.yml`, the README `docker run` line and `global-setup.ts` (`publishLoopback`) names `127.0.0.1`. Grep finds no `-v` volume removal anywhere. The scripts' `.env` copy is guarded by a file-exists check. |
| 10 | Harness safety: the suite can never touch the user's port 8000, `finally` container or `finally-data` volume, and no real key reaches a test container | VERIFIED | `helpers.ts` `assertTestPort` refuses 8000 and `assertThrowaway` requires a `finally-e2e` prefix. `global-setup.ts` and `global-teardown.ts` call both guards before any docker call. `finally-e2e` gets only `LLM_MOCK=true`, `finally-e2e-nokey` gets nothing, and neither has `--env-file` or a volume. `packaging.ts` `assertThrowaway` guards every removal and the script and compose runners reset every `FINALLY_*` variable. Specs run the scripts and compose only from a `mkdtemp` copy. |
| 11 | `test/` installs exactly `@playwright/test` 1.66.0, `typescript` 5.9.3 and `@types/node` 22.20.8 from a committed lock, and nothing is installed before a human approves it | VERIFIED | `test/package.json` pins all three exactly. `test/package-lock.json` has 6 `resolved` entries, all from registry.npmjs.org, and 6 integrity hashes. 04-03-SUMMARY records the human answering "approved" at the checkpoint before any install. |
| 12 | README tells a user how to start, stop, rebuild, use compose, run each suite and get past the Windows execution policy, and no longer claims the project is being planned | VERIFIED | `README.md` has the status line "complete", start, stop, `docker compose up -d` and `down`, `-ExecutionPolicy Bypass`, and the three test commands. `.env.example` has the three variables and the literal-values note. |
| 13 | The Playwright suites are order-independent and idempotent | VERIFIED | `workers: 1`, `retries: 0`. Every e2e and nokey `beforeEach` calls `resetAccount`. The restart spec waits for health in `finally`. No `waitForTimeout` or `networkidle` in `test/`. The only skips are a Windows-platform guard and a missing-harness-container guard. Two consecutive full runs are recorded in 04-04-SUMMARY. |

**Score:** 13/13 truths verified (0 present, behavior-unverified)

### Deferred Items

None. No gap is addressed by a later phase, and Phase 4 is the last phase of the milestone.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `Dockerfile` | Two-stage node:26-slim to python:3.12-slim, `uv sync --locked --no-dev`, one worker, graceful-shutdown backstop | VERIFIED | Contains `--timeout-graceful-shutdown`, a healthcheck, the revision label and `FINALLY_DB_PATH`/`FINALLY_STATIC_DIR`. Built and exercised by the recorded spec runs. |
| `.dockerignore` | Keeps `.env`, `node_modules`, databases, `test/`, `scripts/` out | VERIFIED | Root-level `.env` and `.env.*` only (see WR-01). |
| `.gitattributes` | LF for `.sh`, CRLF for `.ps1` | VERIFIED | `git ls-files --eol` confirms index LF, working-tree CRLF for the `.ps1` files. |
| `scripts/start_mac.sh`, `stop_mac.sh` | Idempotent start and stop | VERIFIED | Tracked, mode 100755, `bash -n` clean. |
| `scripts/start_windows.ps1`, `stop_windows.ps1` | PowerShell equivalents | VERIFIED statically, never run | Human item 1. |
| `docker-compose.yml` | Same volume, loopback port, `.env` | VERIFIED | Parsed with PyYAML. Explicit volume name. |
| `.env.example` | Three variables and the literal-values note | VERIFIED | |
| `backend/app/main.py`, `backend/app/market/stream.py` | Shutdown flag ends SSE streams | VERIFIED | Wired: `lifespan` to `app.state.shutting_down` to `stream_prices.should_stop`. |
| `backend/tests/test_shutdown.py` | At least 80 lines, unit, lifespan and subprocess tests | VERIFIED | 11 tests, 10 ran here and 1 was skipped by the sandbox. |
| `test/` harness, 7 e2e specs, nokey spec, 4 packaging specs, `support/*`, `README.md` | Playwright suite | VERIFIED | All tracked in git (21 files), non-stub. |
| `04-TEST-AUDIT.md` | At least 40 lines of cited coverage, plus the final gate | VERIFIED | About 120 lines, 137 citations all resolved. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `start_mac.sh` | `Dockerfile` | `docker build --build-arg GIT_SHA=...` and the revision label | WIRED | `start_mac.sh:76`, label read at `:82`. |
| `main.py` | `stream.py` | `app.state.shutting_down` | WIRED | Set at `main.py:143`, read at `stream.py:80-83`. |
| `Dockerfile` | `main.py` | `ENV FINALLY_DB_PATH`/`FINALLY_STATIC_DIR` and `app.main:app` | WIRED | `database/__init__.py:37` reads `FINALLY_DB_PATH`. `resolve_static_dir` reads `FINALLY_STATIC_DIR`. |
| `start_windows.ps1` | `start_mac.sh` | Same overrides, flags and messages | WIRED | Compared by reading. |
| `docker-compose.yml` | `Dockerfile` | `build.context .` with `GIT_SHA` arg and a shared image tag | WIRED | |
| `playwright.config.ts` | `global-setup.ts` | `globalSetup` and `globalTeardown`, with projects `e2e`, `nokey` and `packaging` | WIRED | |
| `chat.spec.ts` | `backend/app/llm/mock.py` | Keywords `buy AAPL`, `sell AAPL`, `add PYPL`, `remove PYPL`, `hello` | WIRED | Matches the PLAN.md §9 table. |
| `nokey/chat-unavailable.spec.ts` | `backend/app/errors.py` | `UNAVAILABLE_DETAIL` names `OPENAI_API_KEY` | WIRED | |
| `packaging/scripts.spec.ts` | `scripts/start_mac.sh` | Copy into a temp layout, run with `FINALLY_*` overrides | WIRED | |

### Data-Flow Trace (Level 4)

Not applicable. This phase adds packaging and tests, with no new dynamic-data rendering components. The one runtime change (the shutdown flag) is a control signal, traced under Key Links.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Backend suite on the merged tree | `backend/.venv/bin/python -m pytest -q` | 505 passed, 1 skipped (sandbox socket bind) | PASS |
| Shutdown unit tests | `pytest -rs tests/test_shutdown.py` | 10 passed, 1 skipped (SIGTERM subprocess, sandbox) | PASS (partial) |
| Backend lint and format | `.venv/bin/ruff check app tests` and `ruff format --check app tests` | All checks passed, 80 files formatted | PASS |
| Frontend suite | `npx vitest run` in `frontend/` | 583 passed, 1 skipped (intentional perf spike) | PASS |
| Shell script syntax | `bash -n scripts/start_mac.sh scripts/stop_mac.sh` | OK | PASS |
| Compose file parses | PyYAML load | name `finally`, loopback port, volume `finally-data` | PASS |
| Audit citations resolve | `python3 -I` script over `04-TEST-AUDIT.md` | 137 of 137 found | PASS |
| `tsc --noEmit` and `eslint` (frontend) | My `npx tsc` and `npx eslint` runs printed nothing (clean) | Consistent with the orchestrator's report | PASS |
| `test/` typecheck | Not run: `test/node_modules` is absent, by design | n/a | SKIP |
| Docker stop timing, persistence, compose and scripts specs | Need Docker, which was forbidden for this verification | n/a | SKIP (human item 4) |

### Probe Execution

No `scripts/*/tests/probe-*.sh` exists and no plan declares a probe. The packaging specs are the equivalent and need Docker (see Human Verification).

### Requirements Coverage

Every requirement ID in the five plans' frontmatter is accounted for, and REQUIREMENTS.md maps exactly these nine IDs to Phase 4, so there are no orphans.

| Requirement | Source Plans | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| PKG-01 | 04-01, 04-05 | Multi-stage Dockerfile, single worker, `.dockerignore` keeps `.env`, `node_modules` and db out | SATISFIED | Truths 3 and 6, `image.spec.ts`. |
| PKG-02 | 04-01, 04-05 | Named volume `finally-data` at `/app/db` survives stop, removal and rebuild | SATISFIED | Truth 2, `persistence.spec.ts`. |
| PKG-03 | 04-01, 04-02, 04-05 | Four start/stop scripts, idempotent, loopback, volume kept | SATISFIED for macOS/Linux. Windows is static only. | Truths 1 and 7. Human item 1 remains. |
| PKG-04 | 04-02, 04-05 | Compose on the same volume (explicit name), loopback port and `.env` | SATISFIED | Truth 1, `compose.spec.ts`. |
| PKG-05 | 04-02, 04-04 | `.env.example` with the three variables, and everything except chat works without a key | SATISFIED | Truth 3, `nokey` spec. |
| TEST-01 | 04-02 | Backend pytest covers PLAN.md §12 | SATISFIED | Truth 5, audit table. |
| TEST-02 | 04-02 | Frontend Vitest and RTL cover §12 | SATISFIED | Truth 5, audit table. |
| TEST-03 | 04-03, 04-04, 04-05 | Playwright suite covers all listed scenarios against a no-volume mock container | SATISFIED | Truth 4. |
| TEST-04 | 04-05 | All suites pass and backend lint is clean | SATISFIED | Truth 5 and the Final gate section of the audit. I reproduced backend, frontend and lint here. The Playwright halves are executor-recorded. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (phase files) | - | `TBD`, `FIXME` or `XXX` markers | none | None found in any phase-modified file. |
| `.dockerignore` | 17-18 | WR-01: `.env` and `.env.*` match the context root only, so `backend/.env` or `frontend/.env.local` would be copied into the image | Warning (advisory, latent) | No such file exists today, so SC3 holds now. The `packaging/image.spec.ts` audit would catch it only after the fact. Fix: `**/.env`, `**/.env.*`. |
| `scripts/start_mac.sh`, `start_windows.ps1` | 62-66, 99 | WR-02: `.env` edits are never applied to a running container. The first-run path ("add your key, then open the app") leaves chat on 503 until the user runs stop and then start, which the output and README do not say | Warning (advisory) | Does not break the goal, because the app works and chat degrades as designed. It does hurt the portfolio-piece first impression of the core feature. Fix: print the stop and start hint or recreate the container when `.env` changes. |
| `scripts/start_mac.sh`, `start_windows.ps1` | 76, 109 | WR-03: `--build` uses `docker rm -f` (SIGKILL) on a running container, skipping the graceful shutdown this phase added | Warning (advisory) | A possible cut-off mid chat turn. SQLite stays consistent. |
| `Dockerfile` | 17-69 | WR-04: no `USER` instruction, so uvicorn runs as root | Warning (advisory) | Hardening gap. The port is loopback-only. |
| various | - | IN-01 to IN-07 (health-wait duration, compose-built image warning, startup leak, test hygiene, `.gitignore` for `.env.local`) | Info | See 04-REVIEW.md. All are `open` in 04-REVIEW-DISPOSITION.md. |

The four review warnings are carried forward as advisory. None contradicts a ROADMAP success criterion or a must-have truth, so they are not gaps. WR-02 and WR-01 are worth fixing before the milestone is closed, since both touch the "clone and run" promise.

### Human Verification Required

Per `workflow.human_verify_mode = end-of-phase`, these four items are the end-of-phase checkpoint.

### 1. Windows start and stop scripts

**Test:** On Windows with Docker Desktop, run `powershell -ExecutionPolicy Bypass -File .\scripts\start_windows.ps1` twice, then `stop_windows.ps1` twice, then start again.
**Expected:** `.env` is created, the image builds, and http://localhost:8000 serves a working app. The second start reports "already running". The first stop says the data is kept and the second says "not running". `finally-data` is still listed, a trade survives the restart, and `docker port finally` shows 127.0.0.1:8000.
**Why human:** No Windows host or PowerShell was available. The scripts were reviewed statically only and have never run.

### 2. The user's own data and real model

**Test:** On this Mac with the real `.env`, run `scripts/start_mac.sh --build`, use the app, send one chat message, run `scripts/stop_mac.sh`, then `docker compose up -d`, check the app, then `docker compose down`.
**Expected:** No staleness warning after the rebuild. The existing account is upgraded in place. Chat answers through the real model. Compose shows the same account on 127.0.0.1:8000. `finally-data` remains afterwards.
**Why human:** Uses the real API key and the user's real container and volume. It is also the only check of the script's own build branch.

### 3. Visual polish at 1440 px or wider

**Test:** Watch the packaged app for about a minute and make a trade.
**Expected:** Dark terminal look, fading green and red flashes, sparklines filling in, a responsive main chart, heatmap and P&L chart updating after the trade, and a green connection dot.
**Why human:** Visual quality is a judgment call.

### 4. Re-run the Docker-backed suites on the merged tree

**Test:** `npm --prefix test test` then `npm --prefix test run test:packaging` (needs Docker and a sandbox with port binding).
**Expected:** 33 passed and 8 passed, no `finally-e2e*` leftovers, `finally-data` intact.
**Why human:** The verifier was barred from running Docker or Playwright. The recorded runs came from executor worktrees before the merge.

### Gaps Summary

No gaps. Every ROADMAP success criterion and plan-level must-have is met by artifacts that exist, are substantive and are wired. The backend and frontend suites and lint reproduce on the merged tree. The Docker and Playwright proofs are recorded, internally consistent and well-formed, but were not re-run by this verification. The status is `human_needed` because of the four end-of-phase items above. The Windows scripts have never executed anywhere and carry the most residual risk. The four code-review warnings are advisory, and I recommend fixing WR-01 (a one-line `.dockerignore` change) and WR-02 (a start-script hint) before the milestone ships.

---

_Verified: 2026-12-16T17:05:00Z_
_Verifier: Claude (gsd-verifier)_
