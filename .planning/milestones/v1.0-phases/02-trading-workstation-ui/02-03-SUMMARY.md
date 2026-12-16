---
phase: 02-trading-workstation-ui
plan: 03
subsystem: ui
tags: [typescript, zustand, bigint, vitest, valuation, state-management, validation]

requires:
  - phase: 02-trading-workstation-ui
    provides: "02-01: API client and endpoints, accountStore resources, marketStore, mockApi test harness"
  - phase: 01-api-foundation
    provides: "backend/app/services/valuation.py formulas, ticker rule, trade/watchlist/reset routes"
provides:
  - "round2 and derivePortfolio (lib/portfolio/derive.ts): cent-exact browser valuation matching valuation.py"
  - "useLivePortfolio (hooks/useLivePortfolio.ts): portfolio resource valued at held tickers' live prices"
  - "trade, addTicker, removeTicker, resetAccount (lib/account/actions.ts) with refetch-only semantics"
  - "Last-request-wins sequencing in accountStore, setPortfolio superseding in-flight refreshes, _resetAccountForTests"
  - "TICKER_PATTERN, TICKER_MAX_LENGTH, normalizeTicker, tickerError, parseQuantity and UI-SPEC copy (lib/validation.ts)"
  - "selectionStore with selectTicker, reconcileSelection, moveSelection, selectionAfterRemoval, useSelected, useSelectSeq"
affects: [02-05, 02-06, 02-07, 02-08, 02-09, 02-10, phase-03-chat]

actuals:
  tokens: 12563       # chars/4 over the 12 files changed (50,250 chars)
  tasks: 3
  commits: 6
plan_head_before: 4d4ba07f6aeafcc69c72c3b1f30cd1d5975381e5
plan_head_after: 791582156dccf2127e1fe3207fa5e53b5f54f398

tech-stack:
  added: []
  patterns:
    - "Money on scaled integers: quantity and prices scaled to ten-thousandths, BigInt products, divide-and-round half away from zero to cents"
    - "Per-resource request sequence: a refresh writes only if it is still the most recently started request for that resource"
    - "Mutations never touch local state; they end with a refetch (or the reset response via setPortfolio)"
    - "selectSeq counts explicit user selections only, so default and post-removal moves never prefill the trade bar"
    - "TDD RED via contract-typed skeletons so tests fail on assertions rather than imports"

key-files:
  created:
    - frontend/lib/portfolio/derive.ts
    - frontend/lib/portfolio/derive.test.ts
    - frontend/hooks/useLivePortfolio.ts
    - frontend/hooks/useLivePortfolio.test.tsx
    - frontend/lib/account/actions.ts
    - frontend/lib/account/actions.test.ts
    - frontend/lib/account/accountStore.test.ts
    - frontend/lib/validation.ts
    - frontend/lib/validation.test.ts
    - frontend/lib/ui/selectionStore.ts
    - frontend/lib/ui/selectionStore.test.ts
  modified:
    - frontend/lib/account/accountStore.ts

key-decisions:
  - "Price and avg_cost are both scaled to 4 dp (not price to cents) before the BigInt product; identical for cent prices, and exact if a price ever carries more places"
  - "Percentages (position and header A2) are computed on integers too, divRound((p4 - a4) x 10^4, a4), instead of float round2 of a float quotient, matching Decimal exactly"
  - "Request numbers come from one monotonic counter that is never reset; _resetAccountForTests zeroes only the latest-started map, so a request from before a reset can never look current"
  - "resetAccount resolves with changedTickers [] (it is not a per-ticker change); add/remove report the ticker; trade reports the filled ticker"
  - "weight is 0 (not null) for a priced position when the priced market values sum to 0"

patterns-established:
  - "Import derivePortfolio results through useLivePortfolio; never re-derive totals in a component"
  - "Call trade/addTicker/removeTicker/resetAccount from panels and Phase 3 chat; never patch accountStore after a mutation"
  - "Panels call reconcileSelection on watchlist/positions changes and moveSelection(selectionAfterRemoval(...)) after a removal"

requirements-completed: [UI-08, UI-04, UI-06, MKT-03, MKT-04, PFUI-04]

coverage:
  - id: D1
    description: "Browser valuation matches backend valuation.py: live price, else current_price, else null; exact cents; nulls propagate; no positions gives total = cash"
    requirement: UI-08
    verification:
      - kind: unit
        ref: "frontend/lib/portfolio/derive.test.ts (18 tests)"
        status: pass
      - kind: other
        ref: "400-case randomized cross-check of derivePortfolio against backend value_portfolio (0 mismatches)"
        status: pass
    human_judgment: false
  - id: D2
    description: "useLivePortfolio returns null before data, follows held tickers' prices and does not re-render for unheld tickers"
    requirement: UI-04
    verification:
      - kind: unit
        ref: "frontend/hooks/useLivePortfolio.test.tsx (5 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Overlapping refreshes keep the newest-started response, setPortfolio supersedes in-flight refreshes, failures keep stale data"
    requirement: UI-06
    verification:
      - kind: unit
        ref: "frontend/lib/account/accountStore.test.ts (11 tests)"
        status: pass
    human_judgment: false
  - id: D4
    description: "trade/addTicker/removeTicker/resetAccount refetch server state, surface server details verbatim, treat a remove 404 as removed, keep price series on reset"
    requirement: PFUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/account/actions.test.ts (11 tests)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Ticker and quantity validation match the server rules with the UI-SPEC copy"
    requirement: MKT-03
    verification:
      - kind: unit
        ref: "frontend/lib/validation.test.ts (37 tests)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Single selected ticker with default, reconcile, removal and selectSeq rules"
    requirement: MKT-04
    verification:
      - kind: unit
        ref: "frontend/lib/ui/selectionStore.test.ts (18 tests)"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-15
status: complete
---

# Phase 2 Plan 03: Shared account logic Summary

**Cent-exact browser valuation (BigInt on 4-dp-scaled integers, verified identical to `valuation.py` on 400 random cases), a held-tickers-only `useLivePortfolio` hook, refetch-only mutation actions over a last-request-wins `accountStore`, server-matching input validation, and one selected-ticker store.**

## Performance

- **Duration:** 7 min (execution; context reading before the timer not counted)
- **Started:** 2026-12-15T19:47:55Z
- **Completed:** 2026-12-15T19:54:54Z
- **Tasks:** 3
- **Files modified:** 12 (11 created, 1 modified)

## Accomplishments

- `derivePortfolio` ports `_value_position` / `value_portfolio`:
  - each position is valued at its live SSE price, else `current_price`, else null
  - market value and cost basis are computed in exact cents (BigInt, rounded half away from zero), so P&L at cost is exactly 0
  - one unpriced position nulls `totalValue`, `unrealizedPnl` and `unrealizedPnlPct`, and is never counted as $0 or at cost
  - positions keep the server order
- `round2` rounds on the shortest decimal representation (1.005 → 1.01, 2.675 → 2.68), never returns -0, and passes values printed in exponent form through safely.
- `useLivePortfolio` selects only the held tickers' prices with `useShallow`. It makes one `derivePortfolio` call over one portfolio and one price set.
- `accountStore` refreshes are sequenced per resource. A late response from an older request is dropped (success or failure), and `setPortfolio` supersedes refreshes in flight. The 02-01 rules still hold: loading only before first data, stale data kept on failure, refreshes never throw.
- `actions.ts`:
  - `trade` posts and then refetches portfolio and history
  - `addTicker` normalizes, posts and refetches the watchlist
  - `removeTicker` deletes (a 404 counts as already removed) and refetches the watchlist
  - `resetAccount` applies the reset response and then refetches watchlist and history, keeping the price series
  - errors from the mutation itself reject with the server's `ApiError`; refetch errors are stored on the resource and never reject
- `validation.ts` uses the server's ticker rule (A1: two-letter class suffix, max length 8) and the exact UI-SPEC copy. `parseQuantity` accepts only plain decimals (signs, exponents, hex and separators fail) and ignores trailing zeros when counting decimal places.
- `selectionStore` holds one selected ticker:
  - `selectTicker` bumps `selectSeq`; `reconcileSelection` and `moveSelection` never do
  - `reconcileSelection` keeps a selection that is still watched or held, otherwise picks the first watchlist ticker, else the first position, else null
  - `selectionAfterRemoval` picks the row that took the removed row's place, else the new first row, else the first position, else null

## Task Commits

Each task was committed atomically (TDD: RED then GREEN):

1. **Task 1: Browser valuation and live-portfolio hook**: `26e3bd8` (test), `fdc9cf2` (feat)
2. **Task 3: Input validation and selected-ticker model**: `89d24c2` (test), `11bf182` (feat)
3. **Task 2: Mutation actions and last-request-wins state**: `d20e04f` (test), `7915821` (feat)

**Plan metadata:** see the docs(02-03) commit that adds this file.

## TDD Gate Compliance

Every task has a `test(02-03)` RED commit followed by a `feat(02-03)` GREEN commit. RED evidence was captured with Vitest's `tap-flat` reporter and classified `RED_EVIDENCE_OK` by `check tdd-red-evidence`. The records are in the gitignored `.gsd/tdd-evidence/02-03/`.

- **Task 1 RED**, target `derive.test.ts > derivePortfolio > reproduces the PLAN.md example exactly`: failed with "expected NaN to be 8100". The skeleton returns NaN. This is a genuine assertion failure on the planned behavior.
- **Task 3 RED**, two targets:
  - `selectionStore.test.ts > ... > holds exactly one selection: the latest explicit choice` failed with "expected null to be 'MSFT'".
  - `validation.test.ts > ... > accepts "BF.AB"` failed with "expected 'not implemented' to be null".
  - Both are assertion failures.
- **Task 2 RED**, two targets:
  - `accountStore.test.ts > ... > keeps the response of the most recently started refresh when the first resolves last` failed with "expected 1 to be 2". This is the real ordering bug in the 02-01 store.
  - `actions.test.ts > ... > rejects with the server detail verbatim` failed because the skeleton rejected with a plain Error, not an ApiError. That also fails the planned behavior.
- **Tests that passed in RED, and why:**
  - Task 1: "returns null before data" passes against a skeleton that always returns null.
  - Task 3: "starts with nothing selected" and "does not write state when nothing changes" pass because they describe the skeleton's initial state.
  - Task 2: six status, error and ordering cases pass because they test 02-01 behavior that this plan keeps.
- **Reporter note:** a whole-suite TAP run is malformed, because Vitest's `tap-flat` reporter writes multi-line diffs without indentation. RED evidence was therefore recorded per target with `-t`, as tdd.md allows.

## Files Created/Modified

- `frontend/lib/portfolio/derive.ts`: `round2`, `derivePortfolio`, and the `LivePosition`/`LivePortfolio` types
- `frontend/hooks/useLivePortfolio.ts`: hook combining the portfolio resource with held tickers' live prices
- `frontend/lib/account/accountStore.ts`: per-resource request sequence, `setPortfolio` supersedes, `_resetAccountForTests`
- `frontend/lib/account/actions.ts`: `trade`, `addTicker`, `removeTicker`, `resetAccount`, `ActionResult`
- `frontend/lib/validation.ts`: ticker and quantity rules with the UI-SPEC copy
- `frontend/lib/ui/selectionStore.ts`: the single selected-ticker store and hooks
- Test files beside each module (6 files, 100 tests). The full frontend suite has 136 tests and all pass.

## Decisions Made

See `key-decisions` in the frontmatter. In short:
- Prices are scaled to 4 dp, not cents. This gives the same result for cent prices and stays exact for any finer price.
- Percentages use integer division, so they match Decimal exactly.
- Request numbers come from a monotonic counter that is never reset.
- `resetAccount` reports no changed tickers.

The flagged assumptions A1 (ticker rule) and A2 (header P&L % over total cost basis) were adopted as written in the plan.

## Deviations from Plan

**1. [Ordering] Task 3 executed before Task 2**
- **Found during:** Task 2 planning
- **Issue:** Task 2's `addTicker` imports `normalizeTicker` from `lib/validation.ts`, which Task 3 creates.
- **Fix:** Ran Task 3 (RED and GREEN) before Task 2, so Task 2 imports the finished module instead of a duplicate or a stub.
- **Files modified:** none beyond the plan's list.
- **Commits:** `89d24c2`, `11bf182` precede `d20e04f`, `7915821`.

**2. [Rule 3 - Blocking] Local deferred-fetch helper instead of a promise-returning mockApi route**
- **Found during:** Task 2 RED
- **Issue:** The plan suggests ordering tests use "a route function returning a promise you resolve by hand", but `testing/mockApi.ts` (outside this plan's `files_modified`, shared with sibling plans) answers synchronously.
- **Fix:** `accountStore.test.ts` defines its own `deferredFetch()` that stubs `fetch` with hand-released responses. `mockApi.ts` is unchanged.
- **Files modified:** `frontend/lib/account/accountStore.test.ts`
- **Commit:** `d20e04f`

**3. [Rule 1 - Bug] `round2` exponent-form fallback lost precision for huge values**
- **Found during:** Task 1 GREEN
- **Issue:** `Math.round(1e21 * 100) / 100` returned 999999999999999900000.
- **Fix:** Values of 1e21 or more (already integers) are returned unchanged. Only tiny values (< 1e-6) go through `Math.round(abs * 100) / 100`.
- **Files modified:** `frontend/lib/portfolio/derive.ts`
- **Commit:** `fdc9cf2`

---

**Total deviations:** 3 (1 ordering, 1 blocking, 1 bug). **Impact:** none on the contract. Every exported name and signature matches the plan's `<interfaces>` block.

## Issues Encountered

- Vitest's `tap-flat` output is malformed TAP when a failure has a multi-line diff. Handled by recording RED evidence per target test (see TDD Gate Compliance).

## User Setup Required

None. No external service configuration required.

## Next Phase Readiness

- Plans 02-05 to 02-10 can import `useLivePortfolio`, `derivePortfolio`, the actions, the validation constants and the selection store, all under the names in the plan's interfaces block.
- Phase 3 chat can call `refreshPortfolio`, `refreshWatchlist` and `refreshHistory` after AI actions. Those calls follow the same last-request-wins rule.
- No blockers.

---
*Phase: 02-trading-workstation-ui*
*Completed: 2026-12-15*

## Self-Check: PASSED

All 7 key files exist; all 6 task commits are ancestors of HEAD; full suite 136/136, scoped lint and typecheck clean.
