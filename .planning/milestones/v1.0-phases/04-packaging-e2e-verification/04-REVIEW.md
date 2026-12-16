---
phase: 04-packaging-e2e-verification
reviewed: 2026-12-16T16:47:29Z
depth: standard
files_reviewed: 35
files_reviewed_list:
  - .dockerignore
  - .env.example
  - .gitattributes
  - .gitignore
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
  - test/tsconfig.json
findings:
  critical: 0
  warning: 4
  info: 7
  total: 11
  necessity: 1
status: issues_found
---

# Phase 4: Code Review Report

**Reviewed:** 2026-12-16T16:47:29Z
**Depth:** standard
**Files Reviewed:** 35
**Status:** issues_found

## Summary

I reviewed the packaging layer (Dockerfile, `.dockerignore`, compose, the four start/stop scripts, env template, git attributes), the SSE shutdown-flag change in `backend/app/main.py` and `backend/app/market/stream.py` with its tests, and the whole Playwright harness (config, global setup and teardown, support code, e2e, nokey and packaging specs). The CI/CD rubric (`cicd-review-patterns.md`) and the necessity rubric (`necessity-review.md`) were both read and applied. No Docker, Playwright or container commands were run.

The shutdown fix is sound. I checked it against the installed uvicorn (`Server.capture_signals` / `handle_exit` / `shutdown`): uvicorn installs its handlers with `signal.signal` before lifespan startup, the chained handler forwards to them, and `restore()` runs before uvicorn restores its own originals. The harness safety guards (the `finally-e2e*` name prefix, refusing port 8000, explicit environments, temporary layouts) hold up.

The defects are in packaging and operations:
- `.dockerignore` excludes only the root `.env`, so a nested env file is copied into the image.
- The start scripts never apply a changed `.env` to a running container. As a result, the documented first-run path ("add your key, then open the app") leaves chat on 503.
- `--build` SIGKILLs a running container, which skips the graceful shutdown this phase added.
- The image runs as root.

There are no BLOCKERs. All the findings are Warnings or Info.

## Warnings

### WR-01: `.dockerignore` excludes only the root `.env`; nested env files reach the image

**File:** `.dockerignore:17-18`
**Issue:** Docker resolves `.dockerignore` patterns from the context root. `.env` and `.env.*` therefore match only `<repo>/.env*`, not `backend/.env` or `frontend/.env.local`. The same file uses `**/` for databases (`**/*.db`, line 20) but not for env files. `.gitignore:138` (`.env`, no slash) ignores `.env` at every depth, so a developer can keep a `backend/.env` holding `OPENAI_API_KEY` without git noticing. `Dockerfile:42` (`COPY backend/ /app/`) would then bake it into a layer as `/app/.env`. That includes the `finally:e2e` images the harness builds, which breaks the test/README claim that no real key reaches a test container. A `frontend/.env*` file reaches the build stage, and Next.js inlines any `NEXT_PUBLIC_*` value from it into the static export. `LITELLM_MODE=PRODUCTION` stops litellm from loading the file but does not keep it out of the layer. If the image is pushed (PLAN.md §11 mentions App Runner/Render), the key leaks with it. Only the opt-in `packaging/image.spec.ts` audit would catch this.
**Fix:**
```gitignore
# Secrets and local data: no env file at any depth may enter an image layer
**/.env
**/.env.*
!.env.example        # optional; the Dockerfile does not need it
```
Also add `.env.*` (or `.env.local`) to `.gitignore`, so `frontend/.env.local`, the Next.js convention, cannot be committed (see IN-07).

### WR-02: Start scripts never apply `.env` changes, so the documented first-run path leaves chat on 503

**File:** `scripts/start_mac.sh:62-66,99-100`, `scripts/start_windows.ps1:78-83,133-135`, `README.md:31`
**Issue:** On first run the script creates `.env` with an empty `OPENAI_API_KEY`. It prints "Add your OPENAI_API_KEY to .env to enable AI chat" and then starts the container with that empty key. README line 31 tells the user to add the key "then open http://localhost:8000". The container already read the empty key at `docker run`, and `create_llm_client()` chooses `UnavailableLLMClient` once, at startup (`backend/app/llm/client.py:45-56`). Chat therefore keeps returning 503. The 503 detail says "add OPENAI_API_KEY to .env and restart FinAlly" (`backend/app/errors.py:6-8`), but running the start script again, the obvious "restart", only prints "FinAlly is already running." and leaves the old environment in place. The only fix is stop then start, which neither the script output nor the README mentions. This is the core feature ("buy 10 NVDA") failing on the documented first-run path.
**Fix:** One of:
- Record a hash of `.env` on the container and recreate the container when the hash changes:
  ```bash
  ENV_SHA="$(shasum -a 256 .env | cut -d' ' -f1)"
  RUNNING_SHA="$(docker inspect -f '{{index .Config.Labels "finally.env-sha"}}' "$CONTAINER" 2>/dev/null || true)"
  if [ -n "$RUNNING_SHA" ] && [ "$RUNNING_SHA" != "$ENV_SHA" ]; then
    echo ".env changed since FinAlly started; restarting to apply it."
    docker stop -t 10 "$CONTAINER" >/dev/null && docker rm "$CONTAINER" >/dev/null
  fi
  # ...and add  --label "finally.env-sha=${ENV_SHA}"  to the docker run call
  ```
  On Windows, use `Get-FileHash .env` in the same way.
- At minimum, change the first-run message and README line 31 to: "Add your OPENAI_API_KEY to .env, then run scripts/stop_mac.sh and scripts/start_mac.sh again to enable chat." Make the "already running" branch say the same.

### WR-03: `--build` SIGKILLs a running container and skips the graceful shutdown this phase added

**File:** `scripts/start_mac.sh:76`, `scripts/start_windows.ps1:109`
**Issue:** After a rebuild, both scripts run `docker rm -f "$CONTAINER"`, which kills the container with SIGKILL straight away. The SIGTERM flag (`backend/app/main.py:77-117`) and the 5 s graceful-shutdown backstop never run, so an in-flight request is cut off mid-way. `Portfolio.apply_chat_turn` (`backend/app/services/portfolio.py:403-407`) runs each AI trade in its own transaction and stores the chat turn afterwards in a separate one. A kill in that window leaves trades executed with no chat record of them. The stop scripts use `docker stop -t 10` for this reason (`scripts/stop_mac.sh:30-32`), so the two paths are inconsistent. Under the CI/CD rubric this is a delete-then-create of a live resource.
**Fix:**
```bash
# A rebuilt image needs a fresh container; stop it gracefully first, as stop_mac.sh does.
if docker container inspect "$CONTAINER" >/dev/null 2>&1; then
  docker stop -t 10 "$CONTAINER" >/dev/null || true
  docker rm "$CONTAINER" >/dev/null 2>&1 || true
fi
```
Make the same change in `start_windows.ps1` (`docker stop -t 10 $Container *> $null; docker rm $Container *> $null`).

### WR-04: The runtime image runs uvicorn as root

**File:** `Dockerfile:17-69`
**Issue:** Stage 2 has no `USER` instruction, so uvicorn, the LLM client and everything that parses LLM output or Massive API responses run as UID 0, writing to a root-owned volume. Loopback publishing limits who can reach the port. It does not limit what a bug in a dependency (litellm, httpx, uvicorn) can do once reached: root in the container makes a container escape easier and lets the process write anywhere in the image filesystem. The project aims for production-ready packaging, and PLAN.md §11 lists cloud deployment as a stretch goal, which makes this the image's main hardening gap.
**Fix:**
```dockerfile
RUN useradd --system --uid 10001 --home-dir /app finally \
 && mkdir -p /app/db && chown -R finally:finally /app/db
USER finally
```
A fresh named volume copies the mount point's ownership from the image, so new `finally-data` volumes are writable. Existing root-owned volumes need a one-time `chown`, or an entrypoint that fixes ownership before dropping privileges. Mention this in the README upgrade notes.

## Info

### IN-01: Health-wait loop can take about 3x longer than the "60 s" it reports

**File:** `scripts/start_mac.sh:22,114-127`, `scripts/start_windows.ps1:55,147-162`
**Issue:** The loop runs `HEALTH_WAIT_SECONDS` iterations, each up to 2 s of curl or `Invoke-WebRequest` timeout plus a 1 s sleep. The worst case is about 180 s, but the message says "did not become healthy within 60 s". When curl is missing, the fallback reads Docker's health status. That depends on `--start-interval` (Docker Engine 25+); older engines probe only every 30 s, so a ready app can wait 30 s.
**Fix:** Loop on a deadline (`end=$((SECONDS + HEALTH_WAIT_SECONDS)); while [ "$SECONDS" -lt "$end" ]`) and use the same deadline on Windows (`[DateTime]::UtcNow`).

### IN-02: A compose-built image always triggers the start scripts' stale-image warning

**File:** `docker-compose.yml:17-18`, `scripts/start_mac.sh:80-87`
**Issue:** Compose passes `GIT_SHA: ${GIT_SHA:-unknown}`, and nothing sets `GIT_SHA`, so `docker compose up --build` tags the shared `finally` image with revision `unknown`. The start scripts treat `unknown` as empty and warn "built from an unknown commit" on every run until the user rebuilds with `--build`. Compose itself never warns about a stale image.
**Fix:** Document `GIT_SHA=$(git rev-parse HEAD) docker compose up -d --build` in the compose header and README, or skip the warning when the label is `unknown`.

### IN-03: The market source leaks if chat-client creation fails during lifespan startup

**File:** `backend/app/main.py:124-146`
**Issue:** `source.start()` (line 125) and both background tasks are created before the `try:` at line 145. `create_llm_client()` (line 130) imports litellm when a key is set (`backend/app/llm/client.py:51-53`). If that import or constructor raises, the source task and the tasks are never cancelled. In production the process exits anyway. In-process callers (tests, `async with lifespan(app)`) leak a running task.
**Fix:** Build `ChatService` before `source.start()`, or move the `try:` up to just after `source.start()` so the `finally` covers everything created after it.

### IN-04: `waitForHealth` has no per-request timeout

**File:** `test/support/helpers.ts:149-163`
**Issue:** `fetch()` has no `AbortSignal`, so a connection that is accepted but never answered (for example a half-started container behind docker-proxy) blocks past the deadline. The configured 60–90 s bound is then not enforced, and global setup or a packaging spec hangs until Playwright's own timeout, with a less useful error.
**Fix:** `await fetch(url, { signal: AbortSignal.timeout(2_000) })`.

### IN-05: The persistence spec's `docker build` runs under `execFileSync`'s 1 MiB output cap

**File:** `test/packaging/persistence.spec.ts:78`, `test/support/helpers.ts:97-111`
**Issue:** `docker()` without `inherit` pipes stdout and stderr into `execFileSync`, whose default `maxBuffer` is 1 MiB. With BuildKit plain progress, a build that misses the cache (pruned builder cache, new base image) can exceed that. Node then kills the build with `ENOBUFS`, and the spec fails for a reason unrelated to persistence. Global setup avoids this by passing `inherit: true`.
**Fix:** Pass `{ inherit: true }` for the build, or add `maxBuffer: 64 * 1024 * 1024` in `docker()`.

### IN-06: Impossible-state guard: the `E2E_CONTAINER` env indirection and skip in the restart test

**File:** `test/e2e/sse.spec.ts:99-102`
**Category:** necessity
**Issue:** The test reads `process.env.E2E_CONTAINER` and skips when it is unset. Global setup always runs (`test/playwright.config.ts:17`) and unconditionally sets that variable to the constant `E2E_CONTAINER = "finally-e2e"` (`test/global-setup.ts:72`, `test/support/helpers.ts:20`). The skip cannot fire, and the value is always the exported constant. The indirection adds one risk: if the env hand-off ever broke, the only e2e guard of the fast-shutdown fix would skip silently instead of failing.
**Fix:** Import `E2E_CONTAINER` from `../support/helpers`, drop `test.skip` and the env write in global setup, and keep `assertThrowaway`.

### IN-07: `.gitignore` covers `.env` but not `.env.local` or other `.env.*` variants

**File:** `.gitignore:138`
**Issue:** Only the exact name `.env` is ignored. `frontend/.env.local`, `.env.production` and similar files, which hold keys by Next.js and dotenv convention, would show as untracked and could be committed by mistake. Together with WR-01, nested env files are unprotected in both git and Docker.
**Fix:** Add `.env.*` followed by `!.env.example`.

---

_Reviewed: 2026-12-16T16:47:29Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
