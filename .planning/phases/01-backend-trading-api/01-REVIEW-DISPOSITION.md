---
phase: 01
review: 01-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: open
    title: "Very large trade quantities crash the trade path with HTTP 500"
  - id: WR-01
    severity: warning
    disposition: open
    title: "Rounding cash per trade breaks \"trades don't change total value\" and lets cash be created from nothing"
  - id: WR-02
    severity: warning
    disposition: open
    title: "The same-origin guard can be bypassed by DNS rebinding"
  - id: IN-01
    severity: info
    disposition: open
    title: "A failure after commit returns 500 for a write that succeeded"
  - id: IN-02
    severity: info
    disposition: open
    title: "`transaction()` can hide the original error behind a failed ROLLBACK"
  - id: IN-03
    severity: info
    disposition: open
    title: "A fresh database has no history point until the first 60-second tick"
  - id: IN-04
    severity: info
    disposition: open
    title: "`WatchlistAddRequest` accepts unknown fields; `TradeRequest` rejects them"
  - id: IN-05
    severity: info
    disposition: open
    title: "The `InvalidTickerError` handler is called \"defensive\" but is load-bearing"
  - id: IN-06
    severity: info
    disposition: open
    title: "Unhandled exceptions are logged twice"
  - id: IN-07
    severity: info
    disposition: open
    title: "Impossible-state guard: zero average cost in valuation"
  - id: IN-08
    severity: info
    disposition: open
    title: "Timing-margin tests that may flake on a loaded CI runner"
open: 11
total: 11
recorded: 2026-12-15T16:02:11.640Z
---

# Phase 01: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| CR-01 | critical | open | - |
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |
| IN-05 | info | open | - |
| IN-06 | info | open | - |
| IN-07 | info | open | - |
| IN-08 | info | open | - |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
