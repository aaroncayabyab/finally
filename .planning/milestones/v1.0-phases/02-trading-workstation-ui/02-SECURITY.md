---
phase: "02"
slug: "trading-workstation-ui"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-15"
---

# Phase 02 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Backend → browser (REST and SSE) | Server strings (tickers, error details) and numbers are rendered in the DOM, SVG, tooltips and toasts | Untrusted text and numbers |
| Browser → backend (same origin) | Relative `/api/*` requests; writes pass the Phase 1 D-01 Origin guard | Ticker, quantity and side typed by the user |
| Other web pages → the app | A foreign page could frame the app or send cross-site writes (there is no login) | Clicks and cross-site requests |
| User → `POST /api/portfolio/reset` | The one destructive request in the app | Confirmation intent |
| Backend → P&L chart | Snapshot timestamps and totals decide where the history line breaks | Timestamps and totals |
| Backend → browser and Phase 3 LLM | GET /api/portfolio valuation is the shared contract recomputed by the UI | Positions, P&L |
| Developer machine → `next dev` / dev backend | Dev proxy to the loopback backend; Origin guard relaxed for two loopback origins | Dev requests |
| npm registry → `frontend/node_modules` | Third-party code enters the build | Packages |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-02-01 | Tampering (XSS) | Server strings in `features/**`, `lib/**` | high | mitigate | React text only; 0 raw-HTML props in `app`, `components`, `features`, `lib`, `hooks` | closed |
| T-02-02 | Elevation of privilege (cross-site request) | `lib/api/client.ts` | medium | mitigate | `apiFetch` rejects non-`/` paths (`client.ts:27`); backend Origin guard (`backend/app/api/deps.py`) | closed |
| T-02-03 | Information disclosure | Client bundle | medium | mitigate | 0 `NEXT_PUBLIC_` references | closed |
| T-02-04 | Denial of service (self) | `lib/market/priceStream.ts` | medium | mitigate | Reference-counted single EventSource (`refs`, release function) | closed |
| T-02-05 | Tampering | SSE `applyEvent` input | low | mitigate | `JSON.parse` guarded in `priceStream.ts`; non-finite rows dropped (`marketStore.ts:44-52`) | closed |
| T-02-06 | Information disclosure / EoP | `next dev` proxy | medium | mitigate | `"dev": "next dev --hostname 127.0.0.1"` | closed |
| T-02-07 | Spoofing (clickjacking) | Every backend response | medium | mitigate | `backend/app/api/headers.py`: `X-Frame-Options: DENY`, `frame-ancestors 'none'` | closed |
| T-02-08 | Tampering (MIME sniffing) | Static files and JSON | low | mitigate | `nosniff` and `Referrer-Policy: no-referrer` in `headers.py` | closed |
| T-02-09 | Tampering (XSS) | `Toaster.tsx`, `Panel.tsx` | medium | mitigate | Text rendering only; covered by the phase-wide raw-HTML gate | closed |
| T-02-10 | Denial of service (UI) | `lib/ui/toastStore.ts` | low | mitigate | `MAX_TOASTS = 3`, overflow spliced and timers cleared | closed |
| T-02-11 | Spoofing (UI state) | `components/StatusDot.tsx` | low | mitigate | Always-visible text label with color | closed |
| T-02-12 | Tampering (input) | `lib/validation.ts` → `lib/account/actions.ts` | low | mitigate | Client validation mirrors server; DELETE path uses `encodeURIComponent` (`endpoints.ts:45`) | closed |
| T-02-13 | Tampering (displayed state) | `lib/account/accountStore.ts` | medium | mitigate | Per-key request sequencing (`seq`), last request wins | closed |
| T-02-14 | Information integrity | `lib/portfolio/derive.ts` | medium | mitigate | Unpriced holdings propagate `null` to totals (tested) | closed |
| T-02-15 | Denial of service (self) | `features/Workstation.tsx` | low | mitigate | `reconcileSelection` writes only on change | closed |
| T-02-16 | Tampering (input) | `features/watchlist/AddTickerForm.tsx` | low | mitigate | `maxLength={TICKER_MAX_LENGTH}` and `tickerError` before request | closed |
| T-02-17 | Denial of service (self) | `features/watchlist/WatchlistRow.tsx` | low | mitigate | Memoized rows with per-ticker subscriptions; in-flight guard | closed |
| T-02-18 | Tampering (input) | `features/trade/TradeBar.tsx` | low | mitigate | Click-time validation; server re-validates | closed |
| T-02-19 | Information integrity | `TradeBar.tsx`, `Header.tsx` | medium | mitigate | No optimistic fills; refetch after 2xx only (tested) | closed |
| T-02-20 | EoP (unintended action) | Trade bar keyboard handling | low | mitigate | No `<form>` and no key handler in `TradeBar.tsx` | closed |
| T-02-21 | Denial of service (self) | `features/chart`, `features/pnl` | medium | mitigate | `isAnimationActive={false}` (6 uses); throttles in `lib/chartTiming.ts`, confirmed by the 02-10 profiler spike | closed |
| T-02-22 | Tampering (XSS) | Treemap renderer and tooltip | low | mitigate | React text in SVG and tooltip; phase-wide raw-HTML gate | closed |
| T-02-23 | Denial of service (leak) | History interval in `PnlChart.tsx` | low | mitigate | `clearInterval` in effect cleanup (`PnlChart.tsx:99`) | closed |
| T-02-24 | Tampering (destructive action) | `features/reset/ResetDialog.tsx` | medium | mitigate | Reset only from the confirm button; `inFlight` guard, one request per confirm (tested) | closed |
| T-02-25 | EoP (cross-site request) | `POST /api/portfolio/reset` | medium | mitigate | Origin guard (403) plus anti-framing headers | closed |
| T-02-26 | Tampering (XSS) | Whole frontend | high | mitigate | Phase-wide raw-HTML gate: 0 matches | closed |
| T-02-27 | EoP (cross-site request) | `FINALLY_ALLOWED_ORIGINS` guidance | medium | mitigate | `frontend/README.md` limits it to two loopback origins, binds 127.0.0.1, says never set it in Docker | closed |
| T-02-28 | Denial of service (leak) | `hooks/useThrottledValue.ts` | low | mitigate | `clearTimeout` in cleanup | closed |
| T-02-29 | Tampering (XSS) | Chart tooltips and aria-labels | low | mitigate | React text and plain attributes; raw-HTML gate | closed |
| T-02-30 | Denial of service (self) | `Heatmap.tsx`, `lib/portfolio/heatmap.ts` | medium | mitigate | Animation off; color throttle and frozen layout constants, confirmed by the profiler spike | closed |
| T-02-31 | Denial of service (leak) | `startHeatLayout`, `useElementSize` | low | mitigate | `clearInterval` in `heatmap.ts:118`; ResizeObserver disconnected | closed |
| T-02-32 | Tampering (displayed history) | `lib/portfolio/pnlSeries.ts`, `features/pnl/PnlChart.tsx` | low | mitigate | Tier-aware break rule; outage tests in `pnlSeries.test.ts` (`describe("outages")`); isolated snapshots drawn as dots (`data-isolated`, `PnlChart.tsx:230`) | closed |
| T-02-33 | Denial of service (self) | Series rebuild in `PnlChart.tsx` | low | mitigate | `buildPnlSeries` / `isolatedPoints` memoized (`PnlChart.tsx:105-111`), O(n) over at most 501 points | closed |
| T-02-34 | Tampering (UI integrity) | `removeTicker` in `lib/account/actions.ts` | low | mitigate | Selection hand-off only when the removed ticker is still selected (`actions.ts:56-62`), before the refetch | closed |
| T-02-35 | Denial of service (accessibility) | `features/watchlist/WatchlistRow.tsx` | low | mitigate | Row is a plain container with sibling native buttons; tests assert no role, no tab stop, no nested buttons (`WatchlistRow.test.tsx:390-440`) | closed |
| T-02-36 | Tampering (XSS) | Ticker text in select button, `title`, test ids | low | mitigate | React text and plain attributes; phase-wide raw-HTML gate still 0 matches | closed |
| T-02-37 | Tampering (displayed information) | `FlashPrice` in `features/chart/MainChart.tsx` | low | mitigate | `key={selected}` (`MainChart.tsx:276`); test "does not flash the price when switching tickers" | closed |
| T-02-38 | Denial of service (account totals) | `features/header/Header.tsx`, `lib/market/marketStore.ts` | medium | mitigate | `received` set by any applied event incl. empty (`marketStore.ts:123-130`), gated in `Header.tsx:69-73`; tested with `FakeEventSource` | closed |
| T-02-39 | Tampering (contract drift) | `backend/app/services/valuation.py` response bodies | medium | mitigate | Change confined to `_value_position`; exact-body `test_plan_example_over_http` and `test_multi_lot_pnl_matches_the_reported_average_cost` (`tests/api/test_portfolio_read.py`) | closed |
| T-02-40 | Tampering (displayed P&L) | `frontend/lib/portfolio/derive.ts`, `valuation.py` | medium | mitigate | Both value from the reported 4 dp quantity and avg_cost (`derive.ts:3-36`, `valuation.py:67-68`); same multi-lot example pinned at service, HTTP and browser levels | closed |
| T-02-41 | Tampering (stale artifact) | `frontend/out` static export | low | mitigate | `out/` contains the `watchlist-select-` and `data-breaks` markers | closed |
| T-02-SC | Tampering (supply chain) | npm installs | high | mitigate | Committed `package-lock.json`; packages added in this phase are exact-pinned. The scaffold's own dev tooling (`@types/*`, `eslint`, `typescript`) keeps caret ranges, but `npm ci` installs only the locked versions | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-15 | 32 | 32 | 0 | execute-phase orchestrator (secure-phase, ASVS L1 grep-depth; auditor skipped by short-circuit rule) |
| 2026-12-15 | 42 | 42 | 0 | secure-phase re-run after gap round 02-11..02-14 (ASVS L1 grep-depth; 10 new threats T-02-32..41 verified; auditor skipped by short-circuit rule) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-15

## Security Audit 2026-12-15

| Metric | Count |
|---|---|
| Threats found | 42 |
| Closed | 42 |
| Open | 0 |
