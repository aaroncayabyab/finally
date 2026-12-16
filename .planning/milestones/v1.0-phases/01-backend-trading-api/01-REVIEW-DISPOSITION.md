---
phase: 01
review: 01-REVIEW.md
titles: json
findings:
  - id: CR-01
    severity: critical
    disposition: fixed
    title: "Very large trade quantities crash the trade path with HTTP 500"
  - id: WR-01
    severity: warning
    disposition: open
    title: "`Portfolio.trade` docstring tells the chat executor to skip `TradeRequest`, but `apply_trade` checks only the upper bound"
  - id: WR-02
    severity: warning
    disposition: open
    title: "The same-origin guard can be bypassed by DNS rebinding"
  - id: IN-01
    severity: info
    disposition: open
    title: "The cap keeps the arithmetic inside the Decimal context only if the fill price is bounded, and nothing bounds it"
  - id: IN-02
    severity: info
    disposition: open
    title: "The oversize rejection reuses the insufficient-funds messages, and one test pins them in a state where they are false"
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
open: 10
total: 11
recorded: 2026-12-15T17:00:00.000Z
---

# Phase 01: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| CR-01 | critical | fixed | plan 01-08 (commits 1376d52, eb8e1fb, 1a495a5); confirmed resolved by the incremental review at ba9a5b3 |
| WR-01 | warning | open | incremental review ba9a5b3 (01-08 delta); id reused, replaces the earlier open WR-01 (cent-rounding drift) |
| WR-02 | warning | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-01 | info | open | incremental review ba9a5b3; id reused, replaces the earlier open IN-01 (post-commit failure returns 500) |
| IN-02 | info | open | incremental review ba9a5b3; id reused, replaces the earlier open IN-02 (`transaction()` ROLLBACK masking) |
| IN-03 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-04 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-05 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-06 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-07 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |
| IN-08 | info | open | not reported by the current review: earlier full review, file outside the 01-08 incremental scope |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
