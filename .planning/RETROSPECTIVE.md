# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — MVP

**Shipped:** 2026-12-16
**Phases:** 4 | **Plans:** 37 (90 tasks) | **Sessions:** not tracked

### What Was Built
- A backend trading API built on one locked Portfolio service (`BEGIN IMMEDIATE`, Decimal rules), with snapshots, tiered cleanup and 500-point time-spaced history
- A live "modern fintech" workstation: flashing watchlist with sparklines, main chart, stable P&L heatmap, P&L chart on a true time axis, positions, trade bar and reset. Browser valuation matches the server to the cent
- An AI copilot: `gpt-6-luna` through exact-pinned LiteLLM with a strict schema, plus a deterministic mock. Watchlist changes run before trades, with caps and single flight. The UI shows inline receipts and an "AI did this" glow
- One-command packaging: a multi-stage image, loopback-only publishing, the `finally-data` volume, macOS/Windows scripts, compose and a clean SIGTERM shutdown
- Tests: 506 backend pytest and 583 Vitest, the PLAN.md §12 audit with 137 citations, 33 Playwright E2E tests and an 8-test opt-in packaging suite

### What Worked
- Tracer-bullet first plans in every phase (01-01 trade path, 02-01 export with live prices, 03-01/03-02 mock chat end to end, 04-01 image with scripts). Integration risk came out in wave 1
- Mock LLM first and real model last (03-09). All chat logic was proven with no network, and the real-model spike was one isolated plan
- Code review → disposition → gap-closure waves (01-08, 02-11 to 02-14, 03-10) caught real defects before UAT: a 1e24 quantity returning 500, multi-day P&L history blanking, and a stored chat turn being offered for Retry
- Human supply-chain gates (LiteLLM lock in 03-09, npm lock in 04-03) were placed as blocking checkpoints, not afterthoughts
- E2E harness isolation (`finally-e2e*` names, ports ≠ 8000, no volume) meant test runs could never touch the user's real account

### What Was Inefficient
- Phase 1 and 2 VERIFICATION.md went stale once Phases 3–4 edited shared files (`main.py`, `stream.py`, `Header.tsx`, `Workstation.tsx`), so the milestone closed as an override. Nothing re-ran an earlier phase's verifier after a later phase touched its files
- No `/gsd-audit-milestone` before close; cross-phase integration was covered only by the Phase 4 E2E suite
- Phase 2 needed 4 gap-closure plans after a 10-plan build. P&L tiers, selection hand-off and the 4 dp P&L basis were found in review, not designed up front
- UI polish found in UAT (header overflow at 768–1024 px, chat dock truncation) built up across phases 2 and 3 and was passed, not fixed
- SUMMARY one-liners for 01-05 and 04-05 were empty, which left gaps in the automated accomplishment extraction

### Patterns Established
- One service owns every write. Routes and the chat executor call it, and LLM output gets the same `TradeRequest` validation as HTTP input
- `{"detail": str}` error contract everywhere, including an `/api` JSON 404 catch-all
- Browser-side valuation is mirrored by the backend and checked by a randomized equivalence test
- Review disposition files (`*-REVIEW-DISPOSITION.md`) record accepted residuals with threat IDs instead of silently dropping findings
- Exact pins and human-reviewed lockfiles for any dependency with a known-bad release in range

### Key Lessons
1. When a later phase edits files an earlier phase verified, re-run that phase's verifier, or pick a cross-phase audit, before milestone close, not at close
2. Run `/gsd-audit-milestone` as the explicit last phase step, so close is never an override by default
3. Design the time and rounding semantics (cleanup tiers, 4 dp vs cents) in the plan itself. They were the source of most gap-closure work
4. Treat responsive breakpoints (768, 1024, 1280 px) as UAT acceptance checks with screenshots, not observations to pass

### Cost Observations
- Model mix: not tracked (`model_profile: quality`)
- Sessions: not tracked
- Notable: 348 commits in 3 days (133 docs, 72 test, 56 feat). Planning and verification artifacts outnumber feature commits about 2:1

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | — | 4 | Tracer-first waves, review → gap-closure plans, human lockfile gates |

### Cumulative Quality

| Milestone | Tests | Coverage | Zero-Dep Additions |
|-----------|-------|----------|-------------------|
| v1.0 | 506 pytest + 583 Vitest + 33 E2E (+8 packaging) | §12 audit: 137 citations | — |

### Top Lessons (Verified Across Milestones)

1. *(needs a second milestone to cross-validate)*
