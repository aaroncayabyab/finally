---
phase: 02
review: 02-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: open
    title: "P&L chart line disappears for any history older than a day (fixed 5-minute gap threshold vs thinned and downsampled snapshots)"
  - id: WR-01
    severity: warning
    disposition: open
    title: "Removing the selected watchlist row selects the first row, not the row that took its place"
  - id: WR-02
    severity: warning
    disposition: open
    title: "Main chart price flashes green or red when the user selects a different ticker"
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
  - id: IN-01
    severity: info
    disposition: open
    title: "Heatmap tiles are mouse-only"
  - id: IN-02
    severity: info
    disposition: open
    title: "`apiFetch` drops headers passed as a `Headers` instance or tuple array"
  - id: IN-03
    severity: info
    disposition: open
    title: "Reset failure copy says \"Your account was not changed\" even when the outcome is unknown"
  - id: IN-04
    severity: info
    disposition: open
    title: "Generality without instantiation: `useThrottledValue`'s `ms <= 0` pass-through branch"
open: 10
total: 10
recorded: 2026-12-15T20:43:35.322Z
---

# Phase 02: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| CR-01 | critical | open | - |
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| WR-03 | warning | open | - |
| WR-04 | warning | open | - |
| WR-05 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| IN-04 | info | open | - |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
