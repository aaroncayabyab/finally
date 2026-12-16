---
phase: 02-trading-workstation-ui
plan: 01
subsystem: ui
tags: [nextjs, react, typescript, tailwind, zustand, eventsource, sse, vitest, jsdom, static-export]

requires:
  - phase: 01-api-foundation
    provides: "GET /api/watchlist, /api/portfolio, /api/portfolio/history, the SSE stream, the {detail} error contract and the FastAPI static mount of frontend/out"
provides:
  - "frontend/ Next.js 16.5.1 project (static export to out/, served by FastAPI at /)"
  - "Dev loop shape: next dev on 127.0.0.1 with an /api/* rewrite and compress: false"
  - "API client (apiFetch, ApiError, NETWORK_ERROR) and typed endpoints for every REST route"
  - "marketStore (vanilla Zustand): prices, capped series, status, epoch, applyEvent"
  - "priceStream: reference-counted EventSource, UI-05 status machine, capped backoff after CLOSED"
  - "accountStore: portfolio/watchlist/history resources with never-throwing refreshes"
  - "Workstation shell with WatchlistPanel rows in server order and the Phase 3 chat slot"
  - "Vitest + jsdom harness: FakeEventSource, mockApi, ResizeObserver/matchMedia/dialog shims"
affects: [02-02, 02-03, 02-04, 02-05, 02-06, 02-07, 02-08, 02-09, 02-10, phase-03-chat]

actuals:
  tokens: 13257       # chars/4 over the 28 hand-written or scaffolded files; package-lock.json (307 KB, ~76.8k) excluded
  tasks: 2
  commits: 2
plan_head_before: 9dda5020a007f78e082258704583873a0e4ff0f1
plan_head_after: 8a643453bcf63dedc0d7814d0fee559427898c62

tech-stack:
  added: [next@16.5.1, react@19.3.1, zustand@5.1.0, recharts@3.11.3, geist@1.10.0, lucide-react@1.91.0, clsx@2.1.1, tailwind-merge@3.7.3, tailwindcss@4.3.5, vitest@5.1.2, vite@8.4.4, jsdom@29.1.1, "@testing-library/*"]
  patterns:
    - "Vanilla Zustand stores outside React; components select one field or one entry"
    - "Price series are immutable capped arrays in the store (copy on change, identity kept when unchanged)"
    - "The first SSE event after every open is a baseline that bumps epoch in the same store update"
    - "EventSource created only from connectPrices() inside an effect; the effect returns its release"
    - "Every TS file starts with a header comment naming the file and its backend contract"

key-files:
  created:
    - frontend/next.config.ts
    - frontend/vitest.config.mts
    - frontend/vitest.setup.ts
    - frontend/testing/fakeEventSource.ts
    - frontend/testing/mockApi.ts
    - frontend/app/layout.tsx
    - frontend/app/page.tsx
    - frontend/app/globals.css
    - frontend/lib/api/types.ts
    - frontend/lib/api/client.ts
    - frontend/lib/api/endpoints.ts
    - frontend/lib/format.ts
    - frontend/lib/market/series.ts
    - frontend/lib/market/marketStore.ts
    - frontend/lib/market/priceStream.ts
    - frontend/lib/account/accountStore.ts
    - frontend/features/Workstation.tsx
    - frontend/features/watchlist/WatchlistPanel.tsx
    - frontend/features/Workstation.test.tsx
    - frontend/lib/market/series.test.ts
    - frontend/lib/market/marketStore.test.ts
    - frontend/lib/market/priceStream.test.ts
  modified: []

key-decisions:
  - "Dropped the scaffold's cacheComponents and partialPrefetching: Next 16's static-exports guide says neither is supported with output: export"
  - "Bumped @types/node from the scaffold's ^20 to ^22 so vitest 5's peer range (^22 || >=24) resolves; no new package"
  - "applyEvent drops a removed ticker's series along with its price (full-state semantics), so a re-added ticker starts a fresh sparkline"
  - "connectPrices resets status to connecting and the backoff attempt when the first subscriber arrives after a full release"
  - "Stale EventSource handlers are ignored (es !== source guard) so a closed source can never write status or prices"

patterns-established:
  - "Test reset: marketStore.setState(marketStore.getInitialState(), true) and _resetPriceStreamForTests() in beforeEach"
  - "mockApi routes keyed by 'METHOD /path'; unknown routes get the backend's JSON 404"

requirements-completed: [UI-01, UI-03, UI-05]

coverage:
  - id: D1
    description: "The static export builds to frontend/out and FastAPI serves it at / with the FinAlly title"
    requirement: UI-01
    verification:
      - kind: integration
        ref: "NEXT_TELEMETRY_DISABLED=1 npm --prefix frontend run build && test -f frontend/out/index.html"
        status: pass
      - kind: integration
        ref: "cd backend && .venv/bin/python -c '... TestClient(create_app(static_dir=../frontend/out)).get(\"/\") ...' (200, <title>FinAlly</title>)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Watchlist rows render in GET /api/watchlist order with live SSE prices through both stores (tracer)"
    requirement: UI-01
    verification:
      - kind: unit
        ref: "frontend/features/Workstation.test.tsx#renders watchlist rows in server order with live SSE prices"
        status: pass
    human_judgment: false
  - id: D3
    description: "One store update per SSE event with structural sharing, capped series and baseline epoch"
    requirement: UI-03
    verification:
      - kind: unit
        ref: "frontend/lib/market/marketStore.test.ts (12 tests)"
        status: pass
      - kind: unit
        ref: "frontend/lib/market/series.test.ts (6 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Connection status machine and 1/2/4/8/15 s capped backoff after CLOSED, reset on open, shared ref-counted source"
    requirement: UI-05
    verification:
      - kind: unit
        ref: "frontend/lib/market/priceStream.test.ts (17 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Dev server on 127.0.0.1:3000 streams prices tick by tick through the /api proxy (no gzip buffering)"
    verification: []
    human_judgment: true
    rationale: "Binding next dev and uvicorn needs sandbox approval, so no automated check ran a live dev proxy; config is asserted by grep (compress: false, --hostname 127.0.0.1) and RESEARCH Pitfall 2 verified the behavior live"

duration: 7min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 01: Live-price core and static-export tracer Summary

**Next.js 16 static export served by FastAPI at `/`, with the watchlist (in server order) showing live prices from a reference-counted EventSource. Prices flow through vanilla Zustand stores that write once per event, cap each series at 600 points and bump an epoch on each reconnect baseline.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-15T19:36:32Z
- **Completed:** 2026-12-15T19:43:22Z
- **Tasks:** 2
- **Files modified:** 29 (28 plus `package-lock.json`)

## Accomplishments

- Scaffolded `frontend/` with `create-next-app@16.5.1` (`--empty`, no `src/`, Turbopack + Tailwind 4) and exact-pinned every dependency from the RESEARCH legitimacy audit. Scripts are `dev` (bound to 127.0.0.1), `build`, `lint`, `test` and `typecheck`.
- `next.config.ts` has two shapes. The build shape is `output: "export"`. The dev shape rewrites `/api/:path*` to `FINALLY_API_ORIGIN` (default `http://127.0.0.1:8000`) with `compress: false`.
- The API layer mirrors the as-built backend contracts, including `{detail}` errors, the 204 on DELETE and `quantity` sent as a JSON number.
- `marketStore` and `applyEvent`:
  - write the store once per event, and not at all for an identical event that is not a baseline
  - keep the row object and series array of an unchanged ticker
  - add a point only when a ticker's timestamp changes, up to 600 per ticker
  - drop invalid rows and apply the rest
  - apply full-state removal (a ticker missing from the event disappears)
  - bump `epoch` in the same update as a baseline's prices
- `priceStream` shares one reference-counted EventSource. Status goes connecting → connected → reconnecting (while `CONNECTING`) → disconnected (once `CLOSED`). After `CLOSED` it retries after 1, 2, 4, 8 and then 15 s, resets the delay on a successful open, and clears a pending retry when the last subscriber releases.
- `accountStore` holds three resources whose refresh functions never throw. A failed refresh keeps any data already shown and records the server's `detail`.
- `Workstation` opens the stream and loads server state in effects. `WatchlistPanel` renders memoized rows, each bound to its own ticker. The Phase 3 slot `<aside data-slot="chat" data-testid="chat-slot">` is in place.
- Test harness: 36 tests across 4 files are green. Lint (React Compiler rules on), `tsc --noEmit` and `next build` are clean.

## Task Commits

1. **Task 1: End-to-end live watchlist prices (tracer)**: `a068194` (feat)
2. **Task 2: Prove the live-price core**: `8a64345` (test)

**Plan metadata:** recorded in the docs commit that adds this SUMMARY

## TDD Notes (Task 2, `tdd="true"`)

- **RED:** I wrote 35 behavior tests in `series.test.ts`, `marketStore.test.ts` and `priceStream.test.ts`. On their first run all 35 passed, because Task 1 step 9 had already implemented every rule exactly as specified. The plan's acceptance criteria allow this case ("or is recorded in the SUMMARY as already satisfied by Task 1"), so there is no `feat`/`fix` GREEN commit for Task 2. The source files did not change.
- **Semantic assessment (mutation evidence in place of a failing run):** to show the tests are not vacuous, I changed each rule in the source by hand, one at a time, ran `vitest run lib/market`, then restored the committed file with `git checkout -- <file>`:

  | Mutation | Tests that failed |
  |---|---|
  | M1: no `attempt` reset on open | 1 (reset-to-1 s) |
  | M2: copy the unchanged row instead of reusing it | 1 (row and series identity) |
  | M3: no series cap | 3 |
  | M4: no timer clear on release | 1, after the fix below |
  | M5: no baseline flag on open | 3 |
  | M6: two `setState` calls per event | 3 |
  | M7: manual retry on `CONNECTING` | 2 |
  | M8: keep removed tickers | 1 |
  | M9: no price validation | 1 |
  | M10: uncapped backoff | 1 |

- **Test fix found by mutation:** M4 first survived. The cancel test checked the timer count only after advancing the clock, by which time the stale timer had already fired and done nothing. The test now asserts `vi.getTimerCount()` is 1 before the release and 0 right after it, and M4 now fails.
- **REFACTOR:** none needed.

## Files Created/Modified

- `frontend/package.json`, `package-lock.json`: exact pins and the five scripts
- `frontend/next.config.ts`: the export shape and the dev proxy shape
- `frontend/vitest.config.mts`, `vitest.setup.ts`, `testing/fakeEventSource.ts`, `testing/mockApi.ts`: the jsdom test harness
- `frontend/app/{layout.tsx,page.tsx,globals.css}`: Geist fonts, metadata, UI-SPEC color and radius tokens
- `frontend/lib/api/{types,client,endpoints}.ts`, `lib/format.ts`: the API layer and `formatPrice`
- `frontend/lib/market/{series,marketStore,priceStream}.ts`: the live-price core
- `frontend/lib/account/accountStore.ts`: server-state store
- `frontend/features/Workstation.tsx`, `features/watchlist/WatchlistPanel.tsx`: page shell and thin watchlist
- Tests: `features/Workstation.test.tsx`, `lib/market/{series,marketStore,priceStream}.test.ts`
- Scaffold files kept as generated: `.gitignore`, `AGENTS.md`, `README.md` (plan 02-04 rewrites it), `tsconfig.json`, `eslint.config.mjs`

## Decisions Made

See `key-decisions` in the frontmatter. In short:
- Static-export compatibility overrides the scaffold defaults.
- `@types/node` is bumped to `^22` for vitest's peer range.
- A removed ticker's series is dropped along with its price.
- The status and backoff reset when the first subscriber returns.
- Handlers on a stale source are ignored.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Removed `cacheComponents` and `partialPrefetching` from the scaffolded config**
- **Found during:** Task 1, step 4
- **Issue:** `create-next-app@16.5.1` writes both flags. `node_modules/next/dist/docs/app/guides/static-exports.md` says neither is supported with `output: 'export'`.
- **Fix:** Neither config shape sets them. A header comment in `next.config.ts` records why.
- **Files modified:** `frontend/next.config.ts`
- **Verification:** `next build` produced `out/index.html`, and FastAPI served it with a 200 and the FinAlly title.
- **Committed in:** `a068194`

**2. [Rule 3 - Blocking] Bumped `@types/node` from `^20` to `^22`**
- **Found during:** Task 1, step 2
- **Issue:** The dev install failed with `ERESOLVE`: `vitest@5.1.2` has an optional peer `@types/node ^22 || >=24`, and the scaffold pins `^20`.
- **Fix:** Ran `npm install -D @types/node@^22` (resolved 22.20.8, matching local Node 22). This is a scaffold package that the plan already approved, not a new package.
- **Files modified:** `frontend/package.json`, `frontend/package-lock.json`
- **Verification:** The pinned dev install then succeeded with 0 vulnerabilities.
- **Committed in:** `a068194`

**3. [Rule 1 - Test bug] Strengthened the "cancels a pending retry" test**
- **Found during:** Task 2 mutation check (M4)
- **Issue:** The test could not tell a cleared timer from a timer that fires and does nothing.
- **Fix:** It now asserts the timer count before and right after the release.
- **Files modified:** `frontend/lib/market/priceStream.test.ts`
- **Committed in:** `8a64345`

**Total deviations:** 3 auto-fixed (2 blocking, 1 test bug).
**Impact on plan:** All three were needed to build or to prove behavior. No scope creep. The installed versions are as planned, except that `vite` resolved to 8.4.4 within `^8.4.3` and is saved exact.

## Issues Encountered

- `create-next-app` exited with `RangeError: Maximum call stack size exceeded` in `openSync`, after the install had finished. This is a post-install write blocked by the sandbox. Every scaffold file and `node_modules` were complete, so I continued from that tree.
- `next build` failed inside the sandbox because Turbopack's webpack-loader worker binds a local port ("binding to a port - Operation not permitted"). I ran the build outside the sandbox, and it passed. Later executors and CI need local port binding for `next build`, not only for `next dev`.
- Vitest prints a notice that Vite 8 resolves tsconfig paths natively. `vite-tsconfig-paths` is kept as the plan requires. It is harmless, and a later cleanup could switch to `resolve.tsconfigPaths: true`.

## Known Stubs

- `frontend/features/Workstation.tsx`: the `<aside data-slot="chat" data-testid="chat-slot">` is empty on purpose. It is the Phase 3 reservation from the UI-SPEC, and Phase 3 fills it.
- `WatchlistPanel` is deliberately thin (ticker and price only). Plan 02-02 adds flash, change, sparkline, selection and add/remove.

## Threat Flags

None. Every threat-register item for this plan is mitigated as specified:
- T-02-01: no raw-HTML prop anywhere (grep gate passed).
- T-02-02: relative paths only, and `apiFetch` rejects any non-`/` path.
- T-02-03: no `NEXT_PUBLIC_` variables (grep gate passed).
- T-02-04: one reference-counted source.
- T-02-05: guarded parse and row validation.
- T-02-06: `dev` binds 127.0.0.1.
- T-02-SC: exact pins and a committed lockfile.

## User Setup Required

None. No external service configuration is required.

## Next Phase Readiness

- Plans 02-02 and later can import the stores, hooks, endpoints, `formatPrice`, `FakeEventSource` and `mockApi` under the exact names in the plan's interfaces block.
- Running `next build` (and `next dev`) in the agent sandbox needs local port binding.
- In a fresh worktree, run `npm --prefix frontend ci` first. `backend/.venv` comes from `uv sync --frozen`.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 9 key files exist; commits a068194, 8a64345 and d3b39e5 are ancestors of HEAD; the working tree is clean.
