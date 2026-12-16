# Milestones

## v1.0 MVP (Shipped: 2026-12-16)

**Delivered:** All of `planning/PLAN.md`. FinAlly is a live, streaming AI trading workstation that runs from one command, and the AI executes "buy 10 NVDA" through the same rules as manual trades.

**Phases completed:** 4 phases (1–4), 37 plans, 90 tasks
**Timeline:** 2026-12-14 → 2026-12-16 (3 days)
**Git range:** `6be6405` feat(01-01) → `4142af6` docs(phase-04); 206 files changed, +37,361 / −73 lines outside `.planning/`
**Code:** ~3.7k LOC Python (`backend/app`) + 6.4k LOC backend tests; ~15.9k LOC TypeScript (`frontend/`, app + Vitest); ~1.8k LOC Playwright (`test/`)
**Requirements:** 66/66 v1 requirements checked off
**Closeout type:** override_closeout

**Key accomplishments:**
- **Trading API:** a single locked Portfolio service owns every write. It runs `BEGIN IMMEDIATE` transactions and enforces Decimal trade rules, proven by 20 overlapping buys. It serves the portfolio, trade, watchlist, reset and 500-point time-spaced history endpoints, with 60 s and post-trade snapshots and hourly tiered cleanup.
- **Live workstation UI:** a Next.js 16 static export served by FastAPI. It has flashing watchlist prices and sparklines, a main chart, a stable P&L heatmap, a P&L chart on a true time axis, a positions table, a trade bar and a confirmed reset. All live values are computed in the browser, matching the server to the cent.
- **AI copilot:** chat runs through a hash-locked `litellm==1.113.4` to `gpt-6-luna` with strict structured output, or uses the deterministic `LLM_MOCK` table. Watchlist changes run before trades, with each trade validated and at most 10 of each per reply. Failures store nothing (502/503/504), there is a single-flight 409, and the UI shows inline receipts and an "AI did this" glow.
- **Packaging:** a multi-stage Docker image with a single worker, published on 127.0.0.1 only and storing data in the `finally-data` volume. Start/stop scripts are idempotent on macOS/Linux and Windows, compose gives the same setup, and `docker stop` is clean (SIGTERM ends SSE streams in 0.41 s).
- **Verification:** PLAN.md §12 unit coverage was audited (137 citations). The 33-test Playwright suite on throwaway `finally-e2e*` containers covers every scenario, including a real `docker restart` reconnect. An opt-in packaging suite checks the image, persistence across rebuild and the scripts.

**Known verification overrides:** 2 phases closed with stale verification. Phase 1 and Phase 2 VERIFICATION.md passed 5/5 when they ran, but Phases 3–4 later changed files they cover, so the reports were flagged stale. No `v1.0-MILESTONE-AUDIT.md` was produced. The user chose to close with an override. 0 open artifacts were acknowledged and 0 were carried forward.

**Carried forward:** UI polish found in UAT and low-severity review items (Phase 2 WR-01/WR-02, Phase 1 IN-01/IN-02). They are listed under Active in PROJECT.md.

**Archives:** `milestones/v1.0-ROADMAP.md`, `milestones/v1.0-REQUIREMENTS.md`, `milestones/v1.0-phases/`

---
