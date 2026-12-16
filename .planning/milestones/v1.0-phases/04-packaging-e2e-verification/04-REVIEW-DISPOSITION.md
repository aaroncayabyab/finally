---
phase: 04
review: 04-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: open
    title: "`.dockerignore` excludes only the root `.env`; nested env files reach the image"
  - id: WR-02
    severity: warning
    disposition: open
    title: "Start scripts never apply `.env` changes, so the documented first-run path leaves chat on 503"
  - id: WR-03
    severity: warning
    disposition: open
    title: "`--build` SIGKILLs a running container and skips the graceful shutdown this phase added"
  - id: WR-04
    severity: warning
    disposition: open
    title: "The runtime image runs uvicorn as root"
  - id: IN-01
    severity: info
    disposition: open
    title: "Health-wait loop can take about 3x longer than the \"60 s\" it reports"
  - id: IN-02
    severity: info
    disposition: open
    title: "A compose-built image always triggers the start scripts' stale-image warning"
  - id: IN-03
    severity: info
    disposition: open
    title: "The market source leaks if chat-client creation fails during lifespan startup"
  - id: IN-04
    severity: info
    disposition: open
    title: "`waitForHealth` has no per-request timeout"
  - id: IN-05
    severity: info
    disposition: open
    title: "The persistence spec's `docker build` runs under `execFileSync`'s 1 MiB output cap"
  - id: IN-06
    severity: info
    disposition: open
    title: "Impossible-state guard: the `E2E_CONTAINER` env indirection and skip in the restart test"
  - id: IN-07
    severity: info
    disposition: open
    title: "`.gitignore` covers `.env` but not `.env.local` or other `.env.*` variants"
open: 11
total: 11
recorded: 2026-12-16T16:48:44.185Z
---

# Phase 04: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | open | - |
| WR-02 | warning | open | - |
| WR-03 | warning | open | - |
| WR-04 | warning | open | - |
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
