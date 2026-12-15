---
phase: 02
review: 02-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: open
    title: "Two quick removals can move the selection to a ticker that was already removed"
  - id: WR-02
    severity: warning
    disposition: open
    title: "Server unrealized P&L is now computed from the rounded average, so it disagrees with total value and cash"
  - id: IN-01
    severity: info
    disposition: open
    title: "The P&L age clock is the SSE price timestamp, which under Massive is market time, not the server clock"
  - id: IN-02
    severity: info
    disposition: open
    title: "The P&L chart still has no live tail when nothing is priced"
  - id: IN-03
    severity: info
    disposition: open
    title: "Impossible-state guard — `state.received` clause in `applyEvent`'s early return"
  - id: IN-04
    severity: info
    disposition: open
    title: "The watchlist select button uses toggle semantics (`aria-pressed`) for a single-select choice"
  - id: CR-01
    severity: critical
    disposition: open
    title: "P&L chart line disappears for any history older than a day (fixed 5-minute gap threshold vs thinned and downsampled snapshots)"
  - id: WR-03
    severity: warning
    disposition: open
    title: "Header stats stay as skeletons forever when nothing is priced (empty watchlist and no positions)"
  - id: WR-04
    severity: warning
    disposition: open
    title: "The browser's P&L and P&L % drift from the server because the wire `avg_cost` is quantized to 4 dp"
  - id: WR-05
    severity: warning
    disposition: open
    title: "Watchlist row is `role=\"button\"` with a nested `<button>`, so assistive tech may hide the remove control"
open: 10
total: 10
recorded: 2026-12-15T22:20:25.575Z
---

# Phase 02: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |
| CR-01 | critical | open | - (not in the current review) |
| WR-03 | warning | open | - (not in the current review) |
| WR-04 | warning | open | - (not in the current review) |
| WR-05 | warning | open | - (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
