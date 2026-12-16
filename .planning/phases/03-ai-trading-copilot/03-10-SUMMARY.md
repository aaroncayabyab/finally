---
phase: 03-ai-trading-copilot
plan: 10
subsystem: ui
tags: [zustand, vitest, chat, reconcile, idempotency, gap-closure]

requires:
  - phase: 03-ai-trading-copilot
    provides: "03-05 chat store (submit, reconcile, afterReply, CHAT_TIMEOUT_MS, TIMEOUT_COPY); 03-08 glow and toast wiring"
provides:
  - "Index-free stored-turn match: storedReply(messages, turn) over the fresh GET /api/chat rows"
  - "SentTurn snapshot captured at send time (content, sentAt, historyReady, held)"
  - "export const STORED_TURN_WINDOW_MS = 60_000 (applies only when the history was not loaded at send time)"
  - "normalizeChatText: strips \\s plus NEL (U+0085) so the browser trim and server strip agree (IN-01)"
  - "16 new chat store tests: CR-01 history-in-error reconcile and every CHATUI-04 edge"
affects: [03-REVIEW-DISPOSITION, phase-03-verification, CHATUI-04]

actuals:
  tokens: 5152
  tasks: 2
  commits: 3
plan_head_before: 11a4e6242918e49d6891f5cb6972df4063c8aaf2
plan_head_after: c07881a5dec479a859d43c051592aaa34da20cdc

tech-stack:
  added: []
  patterns:
    - "Reconcile by server identity (normalized text + server created_at), never by a browser-side row count"
    - "Send-time snapshot of what the page already knew, so a mid-flight reload cannot change the match"

key-files:
  created: []
  modified:
    - frontend/lib/chat/chatStore.ts
    - frontend/lib/chat/chatStore.test.ts

key-decisions:
  - "Fixed CR-01 with a client-only match against the fresh server rows; the idempotency key stays rejected (one-way: PLAN.md §8 contract and §7 schema change)"
  - "Pairs the page held as sent at send time are excluded by text and server created_at (multiset), so the match compares no clocks when the history was loaded"
  - "The 60 s clock window applies only when the history was idle or in error at send time, and is written so an unparseable created_at counts as inside it (bias toward 'stored', never toward a second send)"
  - "The last unaccounted same-text candidate wins, and the glow comes from that stored assistant row (T-03-25)"

patterns-established:
  - "Stored-turn match: storedReply(messages, SentTurn) returns the stored assistant row or null"

requirements-completed: [CHATUI-04]

coverage:
  - id: D1
    description: "After a failed history load, a network error or 45 s timeout on a turn the server stored shows the stored rows, sets history ready, glows AAPL as ai, and sends exactly one POST; later sends while the history stays in error reconcile too (CR-01)"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#network error or client timeout after a failed history load (CR-01) > keeps a turn the server stored after a network error, with one POST"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#network error or client timeout after a failed history load (CR-01) > keeps a turn the server stored after the 45 s timeout"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#network error or client timeout after a failed history load (CR-01) > keeps a stored turn on a later send while the history stays in error"
        status: pass
    human_judgment: false
  - id: D2
    description: "A turn the server did not store still fails with NETWORK_ERROR (or TIMEOUT_COPY) and Retry, including an empty re-read and a same-text turn stored before the window"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#fails with the network copy when the re-read holds only other turns"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#stored-turn match rules (CHATUI-04 edges) > fails with Retry when the re-read returns no rows at all"
        status: pass
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#stored-turn match rules (CHATUI-04 edges) > a same-text turn stored one second earlier does not count"
        status: pass
    human_judgment: false
  - id: D3
    description: "History-state invariant: for idle, ready and error at send time, a stored turn leaves no failed or retryable item, and retryChat on the old echo id sends nothing"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#stored-turn match rules (CHATUI-04 edges) > with the history %s at send time, a stored turn is never offered for a second send"
        status: pass
    human_judgment: false
  - id: D4
    description: "CHATUI-04 edges pinned: NEL encoding, identical-text idempotency both ways, window boundary, another tab's turn, last candidate, mid-flight history reload"
    requirement: CHATUI-04
    verification:
      - kind: unit
        ref: "frontend/lib/chat/chatStore.test.ts#stored-turn match rules (CHATUI-04 edges)"
        status: pass
      - kind: other
        ref: "Mutation checks: removing NEL, the held exclusion, the window, last-candidate or the send-time snapshot each turns exactly one test red"
        status: pass
    human_judgment: false
  - id: D5
    description: "No change outside the chat store and its test; POST /api/chat still sends exactly {message}; full frontend gates green"
    verification:
      - kind: other
        ref: "git diff --quiet 11a4e62 HEAD -- backend frontend/lib/api frontend/features (exit 0)"
        status: pass
      - kind: unit
        ref: "npm --prefix frontend run lint -- lib hooks && npm --prefix frontend run typecheck && npm --prefix frontend test (583 passed, 1 skipped)"
        status: pass
    human_judgment: false

duration: 4min
completed: 2026-12-16
status: complete
---

# Phase 3 Plan 10: Index-free stored-turn reconcile (CR-01) Summary

**The chat store now finds a lost-response turn in the fresh GET /api/chat rows by normalized text and server `created_at`, with a send-time snapshot of the rows already known, so a turn the server stored is never offered for Retry, even after a failed history load.**

## Performance

- **Duration:** about 4 min
- **Started:** 2026-12-16T03:05:19Z
- **Completed:** 2026-12-16T03:09:30Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- CR-01 closed: `submit` no longer counts browser-side sent items, and `reconcile(echo, turn, timedOut, generation)` calls `storedReply(messages, turn)`. With the history in error, a dropped POST or the 45 s timeout on a stored turn now ends with the server rows shown, history "ready", AAPL glowing as "ai", and one POST.
- IN-01 closed for the reconcile: `normalizeChatText` strips `[\s\u0085]` at both ends, so a message ending in NEL, which the server strips and the browser keeps, still counts as stored.
- `STORED_TURN_WINDOW_MS` (60 s) is exported. It only applies when the history was not loaded at send time. With the history loaded, the match compares no clocks, and all 48 earlier tests pass unchanged.
- 16 new tests (48 to 64 in `chatStore.test.ts`). Each rule of the match is pinned: a mutation of each rule turns exactly one test red.

## Task Commits

1. **Task 1 (tracer, TDD): reconcile finds the stored turn in the fresh rows**
   - RED `318dd77` (test): four cases in `network error or client timeout after a failed history load (CR-01)`
   - GREEN `bbd41fd` (fix): `SentTurn`, `normalizeChatText`, `storedReply`, `STORED_TURN_WINDOW_MS`, new `reconcile` signature, rewritten header bullet
2. **Task 2 (TDD, pinning): CHATUI-04 edges and the history-state invariant** `c07881a` (test)

## TDD Gate Compliance

- **RED (Task 1):** `npx vitest run lib/chat/chatStore.test.ts --reporter=junit` from `frontend/` exited 1, with 52 tests: 49 passed and 3 failed. The target "keeps a turn the server stored after a network error, with one POST" failed on its first assertion. It expected four sent items and got one item, the "buy 1 AAPL" echo with status "failed". The timeout case and the later-send case failed the same way. The not-stored case passed, as expected. `gsd-tools check tdd-red-evidence` returned `RED_EVIDENCE_OK` (`target_test_failed`, format junit, no report errors).
  - **Semantic assessment:** the target ran and failed on the planned assertion for the intended reason: `known` was 0 after the failed history load, so `storedTurn` read `messages[0]`. There was no load, syntax or fixture fault.
- **GREEN (Task 1):** 52 passed, 0 failed; lint (`lib/chat`) and typecheck clean. Tracer gate: re-ran the verify command, 52 passed, then expanded.
- **Task 2:** these cases pin rules Task 1 already implemented, so they were green on first run, as the plan expected. Mutation checks stood in for RED. Each of these mutations of `chatStore.ts` turned exactly one test red, and the file was restored afterwards:
  - no NEL in the normalization
  - no held exclusion
  - no window
  - first candidate instead of last
  - `held` recomputed at reconcile time
- Gate order: `test(03-10)` 318dd77, then `fix(03-10)` bbd41fd, which descends from it.

## Gate Results

| Gate | Result |
|------|--------|
| `npm --prefix frontend test -- lib/chat/chatStore.test.ts` | 64 passed, 0 failed |
| `npm --prefix frontend test -- features/chat lib/chat hooks/useGlow.test.tsx lib/ui features/Workstation.test.tsx` | 10 files, 190 passed |
| `npm --prefix frontend run lint -- lib hooks && npm --prefix frontend run typecheck && npm --prefix frontend test` | clean, clean, 37 files passed and 1 skipped; 583 passed and 1 skipped |
| `git diff --quiet 11a4e62 HEAD -- backend frontend/lib/api frontend/features` | exit 0 |

The acceptance greps on `chatStore.ts` all passed:
- `messages[known` and `"sent").length`: 0 each
- `export const STORED_TURN_WINDOW_MS` and `function storedReply`: 1 each
- `storedReply(`: 2
- `u0085`: at least 1
- `never offered for a second send`: 1

In `chatStore.test.ts`:
- `it.each`: 3
- `u0085`: 2
- `STORED_TURN_WINDOW_MS`: 2
- `after a failed history load`: 1

Neither file contains a literal NEL byte.

## Files Created/Modified

- `frontend/lib/chat/chatStore.ts`: removed the browser-side count and `storedTurn`, and added `STORED_TURN_WINDOW_MS`, `SentTurn`, `normalizeChatText` and `storedReply`. `reconcile` takes the send-time `SentTurn` and glows from the stored assistant row. The header bullet is rewritten and keeps "never offered for a second send". `canSend`, `sendChat`'s trim, `retryChat`, `clearChat`, `loadChatHistory` and the 200 and HTTP-error paths are unchanged.
- `frontend/lib/chat/chatStore.test.ts`: added the `withFailedHistory` helper, the CR-01 describe block with 4 cases, and the nested `stored-turn match rules (CHATUI-04 edges)` block with 12 cases, 3 of them `it.each` invariant rows. It imports `STORED_TURN_WINDOW_MS`.

## Decisions Made

- The idempotency key stays rejected, per `<mechanism_decision>`. It is the durable fix for WR-06 and T-03-37 if the disposition triage wants one.
- `storedReply` uses a plain indexed `for` loop, not `forEach`, so TypeScript's control-flow narrowing keeps `reply` typed as `ChatMessage | null`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing test] Pinned the "last unaccounted candidate" rule**
- **Found during:** Task 2 mutation check
- **Issue:** The plan's done criterion names "last unaccounted candidate" as a pinned rule, but none of the listed behavior cases told the first candidate from the last. Mutating `reply = answered` to `reply ??= answered` kept every test green.
- **Fix:** Added "takes the last unaccounted same-text turn when there are several". The re-read holds two unaccounted "buy 1 AAPL" pairs, the earlier one executing MSFT. The test asserts that AAPL glows and MSFT does not.
- **Files modified:** `frontend/lib/chat/chatStore.test.ts`
- **Verification:** the mutation now turns this test red. It passes on the real code.
- **Committed in:** c07881a

**2. [Rule 3 - Blocking] Captured RED evidence with Vitest's JUnit reporter, not TAP**
- **Found during:** Task 1 RED
- **Issue:** Vitest's `tap-flat` reporter writes multi-line `actual` and `expected` strings into the YAML block with too little indentation. The classifier rejected the report as `invalid_record` ("Malformed TAP").
- **Fix:** Re-ran the same target through `--reporter=junit --outputFile.junit=…`, as the TDD reference's reporter-rerun rule allows. Recorded `reportPath`, `runStartedAt` and `reportModifiedAt`. The result was `RED_EVIDENCE_OK`.
- **Files modified:** none. The evidence lives in the ignored `.gsd/tdd-evidence/03-10/`.

**3. [Plan wording] `ready` history in the invariant uses a local `atHistory` helper**
- **Issue:** The plan says to reuse `withHistory` for the "ready" row, but that helper is scoped inside the sibling "network error or client timeout" describe block.
- **Fix:** Added an `atHistory(kind)` helper that builds the same routes (ACCOUNT_ROUTES plus `GET /api/chat` returning the older rows). It loads the history for "ready", skips the load for "idle" and calls `withFailedHistory` for "error". The existing block is not changed.

---

**Total deviations:** 3: 1 missing test added, 1 evidence-format workaround, 1 helper-scoping adjustment.
**Impact on plan:** No scope creep, and no production change beyond the plan.

## Issues Encountered

None.

## Known Stubs

None.

## Threat Flags

None. No new network endpoint, auth path, or schema or wire change. T-03-34 is mitigated as planned. T-03-35, T-03-36 and T-03-37 are accepted as recorded in the plan.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Verification gap truth 8 (CR-01) is closed in every history state, so CR-01 and IN-01 can be marked fixed in 03-REVIEW-DISPOSITION.md.
- WR-06 (a turn stored after the reconcile read is still reported as not stored) and T-03-37 (a failed re-read counts as not stored) stay open for the WR-01/WR-06 triage.

---
*Phase: 03-ai-trading-copilot*
*Completed: 2026-12-16*

## Self-Check: PASSED

- FOUND: frontend/lib/chat/chatStore.ts, frontend/lib/chat/chatStore.test.ts
- FOUND commits: 318dd77, bbd41fd, c07881a, all ancestors of HEAD
