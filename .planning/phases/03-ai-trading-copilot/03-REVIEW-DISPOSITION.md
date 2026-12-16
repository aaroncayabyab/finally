---
phase: 03
review: 03-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: open
    title: "Reconcile matches the stored turn by a wrong index after a failed history load, so Retry can run trades twice"
  - id: CR-02
    severity: critical
    disposition: open
    title: "A reset during an in-flight chat reply leaves the AI's trades on the fresh account while the UI shows the reset state"
  - id: WR-01
    severity: warning
    disposition: open
    title: "Reconcile reads have no timeout, so the composer can stay locked indefinitely"
  - id: WR-02
    severity: warning
    disposition: open
    title: "A chat turn's actions commit separately from the turn record; a later failure returns a retryable 500 or stores a false \"failed\""
  - id: WR-03
    severity: warning
    disposition: open
    title: "Composer auto-grow is 2 px short, so a two-line message scrolls inside the textarea"
  - id: WR-04
    severity: warning
    disposition: open
    title: "Receipt truncation clips the fill price, the key fact of an executed trade"
  - id: WR-05
    severity: warning
    disposition: open
    title: "Enter that confirms an IME composition sends the message in Safari"
  - id: WR-06
    severity: warning
    disposition: open
    title: "A reply that lands after the client gave up is never shown, and the account is not refetched"
  - id: IN-01
    severity: info
    disposition: open
    title: "Client `trim()` and server `strip()` disagree on some characters, so `storedTurn` can miss a stored turn"
  - id: IN-02
    severity: info
    disposition: open
    title: "Composer hard-codes `maxLength={2000}` next to its own `MAX_LENGTH` constant"
  - id: IN-03
    severity: info
    disposition: open
    title: "`watch` is rebound to a different type inside `ChatService.send`"
  - id: IN-04
    severity: info
    disposition: open
    title: "Two private `_failed_trade` helpers build the same result shape"
  - id: IN-05
    severity: info
    disposition: open
    title: "Hydration snapshot renders the docked, expanded chat first on every viewport"
  - id: IN-06
    severity: info
    disposition: open
    title: "History \"Retry\" stays clickable during a pending send and can drop the just-sent turn from view"
  - id: IN-07
    severity: info
    disposition: open
    title: "Impossible-state guard — `typeof window === \"undefined\"` in `isChatVisible`"
open: 15
total: 15
recorded: 2026-12-16T02:27:34.738Z
---

# Phase 03: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| CR-01 | critical | open | - |
| CR-02 | critical | open | - |
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| WR-03 | warning | open | - |
| WR-04 | warning | open | - |
| WR-05 | warning | open | - |
| WR-06 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |
| IN-05 | info | open | - |
| IN-06 | info | open | - |
| IN-07 | info | open | - |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
