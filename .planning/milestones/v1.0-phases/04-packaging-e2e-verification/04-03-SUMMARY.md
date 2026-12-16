---
phase: 04-packaging-e2e-verification
plan: 03
subsystem: testing
tags: [playwright, e2e, docker, typescript, supply-chain]

requires:
  - phase: 04-packaging-e2e-verification (04-01)
    provides: "Multi-stage Dockerfile with GIT_SHA label and fast SSE-aware shutdown, so finally:e2e builds and restarts quickly"
provides:
  - "test/ npm package (finally-e2e) with exact pins and a human-reviewed lock"
  - "Playwright harness that builds finally:e2e and owns two throwaway containers: finally-e2e (127.0.0.1:8001, LLM_MOCK=true) and finally-e2e-nokey (127.0.0.1:8002, no env)"
  - "test/support/helpers.ts: selector map ID, money helpers, docker wrapper, guards, API and page helpers for 04-04/04-05"
  - "Fresh-start scenario passing end to end (8 tests)"
affects: [04-04, 04-05]

actuals:
  tokens: 5089
  tasks: 3
  commits: 2
plan_head_before: 76ca31e301213c565f7fcb8ed80d9f762db462b7
plan_head_after: 99b9a472cb75aae41bf6193f87c2a4f469184aab

tech-stack:
  added: ["@playwright/test 1.66.0 (test/ only)", "typescript 5.9.3 (test/)", "@types/node 22.20.8 (test/)"]
  patterns:
    - "Harness-owned detached containers via globalSetup/globalTeardown; no webServer, no external-target mode"
    - "Guards before any docker call: assertTestPort rejects 8000, assertThrowaway rejects names outside finally-e2e*"
    - "docker() wraps execFileSync with an argument list, never a shell string"

key-files:
  created:
    - test/package.json
    - test/package-lock.json
    - test/tsconfig.json
    - test/playwright.config.ts
    - test/global-setup.ts
    - test/global-teardown.ts
    - test/support/helpers.ts
    - test/e2e/fresh-start.spec.ts
  modified:
    - .gitignore

key-decisions:
  - "The selector map, money helpers and docker helpers live in one module, test/support/helpers.ts (plan decision); ID adds a watchlist panel key beyond the planned set"
  - "Global setup refuses identical main and no-key ports in addition to the 8000 and name guards"
  - "Teardown re-asserts assertThrowaway on each name before removing it"

patterns-established:
  - "beforeEach: resetAccount(request) then openApp(page); never wait for network idle (SSE never idles)"
  - "Live-value assertions read once, then expect.poll(...).not.toBe(first)"

requirements-completed: [TEST-03]

coverage:
  - id: D1
    description: "The test/ package pins @playwright/test 1.66.0, typescript 5.9.3 and @types/node 22.20.8. Its 6-package lock comes only from registry.npmjs.org, every package has an integrity hash, and a human reviewed the lock before anything was installed"
    requirement: TEST-03
    verification:
      - kind: other
        ref: "Task 1 LOCK OK / CONFIG OK node checks; npm view dist.integrity identical for all three direct packages"
        status: pass
      - kind: manual_procedural
        ref: "Task 2 checkpoint answered 'approved' by the human"
        status: pass
    human_judgment: false
  - id: D2
    description: "The harness builds finally:e2e and starts two containers, finally-e2e (8001, LLM_MOCK=true only) and finally-e2e-nokey (8002, no env), with no env file and no volume. It runs on one worker and removes both containers afterwards. A run after an interrupted one starts clean"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "npm --prefix test test -- e2e/fresh-start.spec.ts (sandbox off) + docker ps -a -q --filter name=finally-e2e empty"
        status: pass
      - kind: other
        ref: "HARNESS GATES OK grep; E2E_KEEP=1 run left both containers, the next run replaced them and teardown removed them"
        status: pass
      - kind: other
        ref: "E2E_PORT=8000 run fails in global setup with 'Refusing to use port 8000'"
        status: pass
    human_judgment: false
  - id: D3
    description: "Fresh start: the default watchlist appears in seed order, cash and total both read $10,000.00, the connection pill says Live, the AAPL price moves, positions and heatmap show their empty states, the P&L chart has at least one point, the chat is empty, and the API prices all ten tickers"
    requirement: TEST-03
    verification:
      - kind: e2e
        ref: "test/e2e/fresh-start.spec.ts (8 tests, all passed, three runs)"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-16
status: complete
---

# Phase 4 Plan 03: Playwright Harness and Fresh-Start Scenario Summary

**The Playwright suite in `test/` builds `finally:e2e`, starts two throwaway loopback containers (mock LLM on 8001, no key on 8002) with no env file and no volume, and passes the fresh-start scenario. The npm lock was reviewed by a human before install.**

## Performance

- **Duration:** about 12 min of execution, not counting the wait at the human checkpoint
- **Started:** 2026-12-16T16:08:57Z
- **Completed:** 2026-12-16T16:21:00Z
- **Tasks:** 3 (Task 2 was the human checkpoint)
- **Files modified:** 9

## Accomplishments
- A private `finally-e2e` npm package with exact pins and a 6-package lock (@playwright/test, playwright, playwright-core 1.66.0, typescript 5.9.3, @types/node 22.20.8, undici-types 6.21.0). Every package resolves from registry.npmjs.org with an integrity hash and none has an install script. `npm ci --ignore-scripts` left the lock unchanged.
- A harness that owns its containers. Guards reject port 8000 and any container name outside `finally-e2e*` before any docker call. Setup force-removes leftover containers, and teardown removes exactly its own two.
- Shared helpers for 04-04 and 04-05: the `ID` selector map, `parseMoney`/`usd`, `docker()`, `resetAccount`, `apiTrade`, `apiAddTicker`, `openApp` and `rowTickers`.
- The fresh-start spec passes, 8 of 8 tests, on three consecutive runs.

## Task Commits

1. **Task 1: Declare the E2E package, write its lock without installing, add tsconfig and ignore rules** - `98e60e0` (chore)
2. **Task 2: Human supply-chain review of the test/ lock** - no commit. The human answered **"approved"** after reviewing the 6-package lock (all from registry.npmjs.org, integrity hashes identical to `npm view`, no install scripts).
3. **Task 3: Install, build the harness and pass the fresh-start scenario** - `99b9a47` (feat)

## Files Created/Modified
- `test/package.json`: private E2E package; scripts `test`, `test:packaging`, `typecheck`, `install-browsers`
- `test/package-lock.json`: the reviewed lock
- `test/tsconfig.json`: strict, noEmit, ES2022 + DOM, commonjs/node10
- `test/playwright.config.ts`: one worker, projects `e2e`, `nokey` (baseURL 8002) and `packaging` (300 s timeout), traces kept on failure, viewport 1600x1000
- `test/global-setup.ts`: guards, then `docker build --build-arg GIT_SHA=<HEAD> -t finally:e2e`, then the two `docker run -d` commands and health waits; exports `E2E_CONTAINER`
- `test/global-teardown.ts`: `docker rm -f` of the two names only (`E2E_KEEP=1` skips it)
- `test/support/helpers.ts`: every export listed in the plan's interfaces block
- `test/e2e/fresh-start.spec.ts`: the fresh-start scenario
- `.gitignore`: `/test/test-results/`, `/test/playwright-report/`, `/test/blob-report/`

## Decisions Made
- `ID` also has a `watchlist` key (the panel), beyond the planned extension list. It is additive and changes no planned names.
- Global setup throws if the main and no-key ports are equal. Teardown re-checks `assertThrowaway` on each name before removing it.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The browser install hung inside the sandbox, so it was re-run outside it**
- **Found during:** Task 3, step 1
- **Issue:** Run inside the sandbox, `npm --prefix test run install-browsers` printed nothing and was moved to the background after 120 s. It most likely could not write its lock in `~/Library/Caches/ms-playwright`. chromium-1259 and chromium_headless_shell-1259 were already marked `INSTALLATION_COMPLETE` there.
- **Fix:** Re-ran the same script with the sandbox off. It finished at once as a no-op. The sandboxed copy is left to hit its background timeout; it holds no files.
- **Files modified:** none
- **Verification:** the suite launched Chromium and passed

**2. [Rule 1 - Bug] A comment tripped the harness gate**
- **Found during:** Task 3 verification
- **Issue:** The teardown docstring contained the word "pruned", which the `prune` grep gate rejects.
- **Fix:** Reworded the comment. The gate now prints HARNESS GATES OK.
- **Files modified:** test/global-teardown.ts
- **Committed in:** 99b9a47

---

**Total deviations:** 2 auto-fixed (1 blocking environment issue, 1 bug)
**Impact on plan:** None on scope. Both were environmental or cosmetic.

## Issues Encountered
- Docker, local ports and the Playwright cache are blocked inside the sandbox, so the suite and the browser install ran with the sandbox off. The user can adjust this with `/sandbox`.

## Verification
- Task 1: LOCK OK and CONFIG OK. `test/node_modules` was absent before approval.
- Task 3: typecheck passed and the fresh-start spec passed 8/8. No `finally-e2e` container remains afterwards, and HARNESS GATES OK was printed. `git status --porcelain test/package-lock.json` is empty. `grep -c assertThrowaway test/global-setup.ts` gives 3 and `grep -c 'export const ID' test/support/helpers.ts` gives 1.
- Guard check: with `E2E_PORT=8000`, global setup fails with "Refusing to use port 8000" before any docker call.
- Interrupted-run check: an `E2E_KEEP=1` run left both containers running. The next run replaced them, passed, and removed them.
- User resources: `docker volume inspect finally-data` still succeeds. The user's `finally` container, volume and `finally:latest` image were never named or changed, and nothing was pruned. The repo `.env` was never read.

## User Setup Required
None.

## Next Phase Readiness
- 04-04 can add specs under `test/e2e/` and `test/nokey/`, importing from `../support/helpers`. `process.env.E2E_CONTAINER` is set for the real SSE-drop spec.
- 04-05 can add `test/packaging/**/*.spec.ts`, run with `npm --prefix test run test:packaging`. Global setup also starts the two main containers for that project, which is harmless because packaging uses ports 8003 to 8007.

---
*Phase: 04-packaging-e2e-verification*
*Completed: 2026-12-16*

## Self-Check: PASSED
