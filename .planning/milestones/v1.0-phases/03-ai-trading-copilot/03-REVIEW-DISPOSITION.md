---
phase: 03
review: 03-REVIEW.md
titles: json
findings:
  - id: WR-07
    severity: warning
    disposition: skipped
    title: "With the history not loaded, a server clock more than 60 s behind the browser brings CR-01 back (stored turn offered for Retry)"
  - id: WR-08
    severity: warning
    disposition: skipped
    title: "A failed reconcile re-read still offers Retry when the history is not loaded, the state in which the re-read is most likely to fail"
  - id: IN-08
    severity: info
    disposition: open
    title: "With the history loaded, any same-text turn the page never held counts as this send, with no time bound"
  - id: IN-09
    severity: info
    disposition: open
    title: "`normalizeChatText` comment misstates where browser and server trimming disagree"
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
open: 17
total: 19
recorded: 2026-12-16T03:15:41.251Z
---

# Phase 03: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-07 | warning | skipped | accepted residual risk (T-03-35); human decision in 03-UAT.md test 11, 2026-12-16 |
| WR-08 | warning | skipped | accepted residual risk (T-03-37); human decision in 03-UAT.md test 11, 2026-12-16 |
| IN-08 | info | open | - |
| IN-09 | info | open | - |
| CR-01 | critical | open | - (not in the current review) |
| CR-02 | critical | open | - (not in the current review) |
| WR-01 | warning | open | - (not in the current review) |
| WR-02 | warning | open | - (not in the current review) |
| WR-03 | warning | open | - (not in the current review) |
| WR-04 | warning | open | - (not in the current review) |
| WR-05 | warning | open | - (not in the current review) |
| WR-06 | warning | open | - (not in the current review) |
| IN-01 | info | open | - (not in the current review) |
| IN-02 | info | open | - (not in the current review) |
| IN-03 | info | open | - (not in the current review) |
| IN-04 | info | open | - (not in the current review) |
| IN-05 | info | open | - (not in the current review) |
| IN-06 | info | open | - (not in the current review) |
| IN-07 | info | open | - (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
