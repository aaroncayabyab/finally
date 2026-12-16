---
phase: "04"
slug: "packaging-e2e-verification"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-16"
---

# Phase 04 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Host network → container port | No login: anyone reaching the published port can trade and spend OpenAI credit | HTTP API calls, LLM spend |
| Repo working tree → Docker build context | Secrets, host virtualenvs, `node_modules` and local databases could enter image layers | `.env` (OPENAI_API_KEY), SQLite files |
| Registries (Docker Hub, ghcr.io, mcr, npm, PyPI) → image / host | Third-party code enters at build and test-install time | Base images, uv binary, npm and Python packages |
| Host shell → user data | Start/stop scripts and compose run docker commands next to the user's `finally-data` volume and `.env` | User account database, API key |
| Compose tooling → `.env` | `docker compose config` resolves and prints `env_file` values | OPENAI_API_KEY |
| Test harness → Docker daemon / app API | Playwright specs create, restart and delete containers, volumes and an image tag, and reset accounts | Container lifecycle, account state |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-04-01 | Elevation of privilege | scripts/start_mac.sh publish | high | mitigate | `--publish "127.0.0.1:${PORT}:8000"` only (`scripts/start_mac.sh:107`) | closed |
| T-04-02 | Information disclosure | `.env` in image layers | high | mitigate | `.dockerignore` lists `.env` and `.env.*`; `scripts/` and `test/` also excluded | closed |
| T-04-03 | Tampering / DoS | start/stop scripts vs user data | high | mitigate | No volume removal or prune in `scripts/` or `docker-compose.yml`; `.env` copied only when missing (`start_mac.sh:63`, `start_windows.ps1:79`) | closed |
| T-04-04 | Tampering (integrity) | SQLite writes during `docker stop` | medium | mitigate | Shutdown flag ends SSE streams (`backend/app/main.py:77` `chain_shutdown_signals`); `--timeout-graceful-shutdown 5` in Dockerfile CMD; `docker stop -t 10` in stop scripts | closed |
| T-04-05 | Tampering | Base images and uv binary | medium | mitigate | Pinned `node:26-slim`, `python:3.12-slim`, `ghcr.io/astral-sh/uv:0.13.15`; `npm ci` and `uv sync --locked` | closed |
| T-04-06 | Elevation of privilege | Container runs as root | low | accept | See AR-04-01 | closed |
| T-04-07 | Information disclosure | `.env` permissions on the host | medium | mitigate | `chmod 600 .env` on creation (`start_mac.sh:64`); Windows copy inherits the user-profile ACL; scripts never print `.env` | closed |
| T-04-08 | Tampering | Host `.venv` / `node_modules` shadowing the image | medium | mitigate | `.dockerignore` excludes `**/.venv`, `**/node_modules`, `frontend/out`, `backend/static` | closed |
| T-04-09 | Repudiation / Tampering | Stale `finally` image | low | mitigate | `GIT_SHA` build arg and `org.opencontainers.image.revision` label (Dockerfile:55-56); `start_mac.sh:85` warns with the `--build` hint on mismatch | closed |
| T-04-10 | Elevation of privilege | docker-compose.yml ports | high | mitigate | Single port entry `"127.0.0.1:${FINALLY_PORT:-8000}:8000"` (`docker-compose.yml:22`) | closed |
| T-04-11 | Tampering / DoS | Compose volume naming | medium | mitigate | Explicit `name: ${FINALLY_VOLUME:-finally-data}` (`docker-compose.yml:38`) | closed |
| T-04-12 | Elevation of privilege | scripts/start_windows.ps1 publish | high | mitigate | `--publish "127.0.0.1:${Port}:8000"` (`start_windows.ps1:139`) | closed |
| T-04-13 | Information disclosure | `docker compose config` printing the key | high | mitigate | Compose specs run only on temporary copies with a placeholder `.env` (`test/support/packaging.ts`) | closed |
| T-04-14 | Tampering | `FINALLY_*` overrides | low | accept | See AR-04-02 | closed |
| T-04-15 | Tampering / DoS | Specs resetting the user's account | high | mitigate | `assertTestPort` rejects 8000 and `assertThrowaway` rejects non-`finally-e2e*` names (`test/support/helpers.ts:132-146`); no `:8000"` literal in the harness | closed |
| T-04-16 | Information disclosure / EoP | E2E containers reading `.env` or calling the real LLM | high | mitigate | `finally-e2e` gets only `LLM_MOCK=true`, `finally-e2e-nokey` gets nothing; no `--env-file` in the harness (`test/global-setup.ts`) | closed |
| T-04-17 | DoS (data loss) | Teardown deleting user resources | high | mitigate | Teardown removes only the two guarded names (`test/global-teardown.ts:13-14`); no prune anywhere | closed |
| T-04-18 | Information disclosure / DoS (credit) | Chat specs calling the real LLM | high | mitigate | Specs target only the mock and no-key containers and assert exact mock replies | closed |
| T-04-19 | Tampering (test integrity) | State leaking between specs | medium | mitigate | `resetAccount` in `beforeEach`, one worker, restart spec waits for health | closed |
| T-04-20 | DoS (data loss) | Packaging cleanup touching user resources | high | mitigate | `removeContainer` / `removeVolume` call `assertThrowaway`; `removeImage` allows only `finally:e2e-persist` (`test/support/packaging.ts:148-166`) | closed |
| T-04-21 | DoS | `docker restart` on the wrong container | high | mitigate | Name from `E2E_CONTAINER` passes `assertThrowaway` (`test/e2e/sse.spec.ts:102`); `docker()` uses an argument array | closed |
| T-04-22 | Information disclosure | Script and compose specs exposing the real key | high | mitigate | Specs run in `mkdtemp` copies under `os.tmpdir()` with a guarded prefix (`test/support/packaging.ts:36-68`) | closed |
| T-04-SC | Tampering | npm/pip installs (all five plans) | high | mitigate | Exact pins in `test/package.json`; human-approved `test/package-lock.json` installed with `npm ci --ignore-scripts`; image uses `npm ci` and `uv sync --locked`; PowerShell parser image run with `--network none` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-04-01 | T-04-06 | Container runs as root: publishing is loopback-only, the image holds no secrets, and the existing `finally-data` volume holds a root-owned database. Revisit before any cloud deployment | Plan 04-01 (accept disposition) | 2026-12-16 |
| AR-04-02 | T-04-14 | `FINALLY_*` overrides are opt-in variables for tests; the publish address stays 127.0.0.1 whatever they are set to, and the defaults match PLAN.md | Plan 04-02 (accept disposition) | 2026-12-16 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-16 | 23 (27 rows, T-04-SC in 5 plans) | 23 | 0 | secure-phase orchestrator (ASVS L1 grep depth, block_on: high; auditor skipped per short-circuit rule) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-16
