# Phase 2: Trading Workstation UI - Research

**Researched:** 2026-12-15
**Domain:** Next.js 16 static-export SPA fed by an SSE price stream; external price store; Recharts 3; Tailwind 4 theme
**Confidence:** HIGH for versions, backend contract and the dev SSE path (verified live this session). MEDIUM for Recharts runtime performance and treemap stability (needs the profiler spike).

<user_constraints>
## User Constraints

No CONTEXT.md exists for this phase. The approved UI design contract `02-UI-SPEC.md` (status: approved 2026-12-15) stands in as the locked user decisions. The planner MUST honor it verbatim. Its locked rows are reproduced here:

### Locked Decisions (from 02-UI-SPEC.md "Locked upstream decisions")

| Source | Decision |
|--------|----------|
| PROJECT.md Key Decisions, REQUIREMENTS UI-01 | "Modern fintech" style (Robinhood/TradingView feel: rounded panels, generous spacing, smooth motion, gradient area fills, soft glow on selected and focused elements) replaces PLAN.md's "Bloomberg terminal" wording. Every PLAN.md panel stays |
| PLAN.md §2 | Dark only, background around `#0d1117`, muted gray borders, no pure black. Brand colors: yellow `#ecad0a`, blue `#209dd7`, purple `#753991` |
| REQUIREMENTS PFUI-04 | Buy is green, Sell is red; purple is for every other submit button |
| REQUIREMENTS MKT-02 | Flash on a change of the **displayed (rounded)** price, ~500 ms, never on first paint or a reconnect snapshot, restarts reliably on consecutive ticks |
| REQUIREMENTS UI-02 | Tabular figures, shared formatters, explicit signs, color always paired with a sign or arrow, `—` for null (never 0 in sums) |
| REQUIREMENTS SNAP-02 | When any held ticker has no price, total value is `null` and the header shows `—` |
| REQUIREMENTS UI-09 | Motion respects `prefers-reduced-motion` |
| REQUIREMENTS Out of Scope | No light theme, no trade confirmation dialog, no Enter-to-submit in the trade bar, no global trading hotkeys, no optimistic trade updates, no timeframe selector or candles, no confetti or sounds |
| REQUIREMENTS v2 (deferred) | Not in this phase: dashed reference lines (VIS-01), rolling-digit header total (VIS-02), status-dot tooltip (VIS-03), cost estimate (FLOW-01), weight %/sort/Close prefill (FLOW-02), keyboard nav (FLOW-03), suggested prompt chips (AIX-01) |

The UI-SPEC also fixes these, and the planner must not re-open them:
- Design System: hand-built primitives, `clsx` + `tailwind-merge`, Recharts 3, `lucide-react`, Geist from the `geist` package
- The spacing, typography, color token, layout, motion and copy tables
- The `data-testid` list
- The Phase 3 reservations (`<aside data-slot="chat" data-testid="chat-slot">`, `data-highlight="ai"`)

### Claude's Discretion (explicitly delegated to the planner by UI-SPEC and ROADMAP)
- The stale-stream rule for the yellow dot (Open Decision 9). Resolved below: **no silence-based rule**.
- The treemap relayout cadence ("at most every 5 s, exact cadence set by the Recharts performance spike")
- The price-store design (Zustand vs `useSyncExternalStore`), TanStack Query or not, the `src/` layout and the dev SSE path. All are resolved below.

### Deferred Ideas (OUT OF SCOPE)
Everything in REQUIREMENTS "v2 Requirements" and "Out of Scope". This also excludes the chat panel itself (Phase 3). Phase 2 only renders the empty `chat-slot` aside.
</user_constraints>

## Summary

The backend that this UI consumes is complete and was probed live this session. Every route returns PLAN.md shapes with `{"detail": str}` errors. The SSE stream sends `retry: 2000`, then one full-state event per cache change. Rows are **sorted by ticker**, not watchlist order. All state-changing routes carry the D-01 Origin guard. Two facts change the dev setup. A Next.js dev rewrite proxy **does buffer SSE** for any client that sends `Accept-Encoding: gzip`, which every browser does: no event arrived in 5 s. Setting `compress: false` in dev restores the ~500 ms cadence. The second fact is that the proxy forwards a `localhost:3000` Origin that the backend rejects with 403 unless `FINALLY_ALLOWED_ORIGINS` is set.

The frontend is a single page in `app/`. Its parts:
- A Zustand 5 vanilla store holds live prices, connection status and a stream "epoch". Mutable per-ticker ring buffers sit outside React.
- A second small Zustand store holds server state (portfolio, watchlist, history). Action helpers run a mutation, then the refetch, and return the tickers that changed.
- No TanStack Query.
- Components subscribe through narrow selectors.
- Recharts 3 draws the main chart, the P&L chart and the treemap. `isAnimationActive={false}` and the `responsive` prop are set on each.
- Sparklines are plain SVG paths.

`eslint-config-next@16.5.1` turns on the React Compiler lint rules (`react-hooks/refs`, `purity`, `set-state-in-effect`, `immutability`) as **errors**. This forces the flash and ring-buffer code into effects and imperative DOM updates. Reading or writing refs during render, or calling `Date.now()` there, is not allowed.

The local machine runs Node 22.15.0. That is enough for Next 16, Vitest 5, Vite 8 and ESLint 10, but **not** for jsdom 31, which needs ≥ 22.22.2. Pin jsdom 29.1.1. The sandbox also blocks writes to `~/.npm/_cacache` and blocks binding local ports. Executors need `npm_config_cache=$TMPDIR/npm-cache`, and they need sandbox approval for any dev server.

**Primary recommendation:**
- **Scaffold:** run `create-next-app@16.5.1` with no `src/`, no React Compiler, and Turbopack with Tailwind 4.
- **Dev config:** `next.config.ts` sets `output: 'export'` only for builds. In dev it uses `rewrites` plus `compress: false`, and the backend runs with `FINALLY_ALLOWED_ORIGINS=http://localhost:3000`.
- **State:** build the Zustand price store and the action helpers first, then the panels on top.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Live price transport (SSE) | API / Backend | Browser | Backend owns the cache and stream (`/api/stream/prices`); browser only consumes via `EventSource` |
| Connection status, reconnect backoff | Browser / Client | — | Derived from `EventSource.readyState`; the manual reconnect after `CLOSED` is client logic (UI-05) |
| Ring buffers (~600 pts/ticker), sparklines, main chart series | Browser / Client | — | PLAN §10: no price-history endpoint; history exists only since page load |
| Live total value, position values, unrealized P&L | Browser / Client | API (cash, qty, avg cost) | UI-08: computed in the browser from the stream + `GET /api/portfolio` |
| Trade execution, validation of record | API / Backend | Browser (pre-validation for UX only) | Server fills at its cached price and is authoritative; client validation only avoids pointless requests |
| Watchlist add/remove, reset | API / Backend | Browser (refetch) | All writes go through the Phase 1 `Portfolio` service; UI refetches after |
| Portfolio history (P&L chart data) | API / Backend | Browser (live tail point) | Snapshots in SQLite; browser appends the live total as the last point |
| Static asset serving | Frontend Server (FastAPI `app.frontend`) | CDN/Static: none | Phase 1 already serves `frontend/out` or `backend/static` at `/`; no Next server at runtime |
| Theme, motion, layout | Browser / Client | — | Tailwind 4 `@theme` tokens, CSS keyframes, `prefers-reduced-motion` |

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| UI-01 | Next.js TS static export, Tailwind, dark modern-fintech theme, PLAN colors | Standard Stack; `next.config.ts` pattern (verified build to `out/`); Tailwind 4 `@theme` tokens; geist fonts via `next/font/local` |
| UI-02 | Tabular figures, shared formatters, explicit signs, `—` for null | `lib/format.ts` pattern (cached `Intl.NumberFormat`, `signDisplay: 'exceptZero'`, U+2212 replace); Pitfall 7 (negative zero) |
| UI-03 | EventSource → ~600-pt ring buffer per ticker, only changed components update | Pattern 1 (marketStore + structural sharing + timestamp dedup); Zustand v5 `useStore(store, selector)` |
| UI-04 | Header live total, cash, connection dot | Pattern 2 status machine; Pattern 4 `useLivePortfolio` |
| UI-05 | Reconnect with backoff after `CLOSED`, no reload | Verified: through the dev proxy a down backend yields HTTP 500 → `CLOSED`; direct, it is a network error → `CONNECTING`. Pattern 2 handles both |
| UI-06 | Reset after confirm dialog; every panel refreshes | `actions.reset()` → refetch portfolio, watchlist, history; Dialog via native `<dialog>` |
| UI-07 | Loading/empty/error states; desktop-first, tablet usable | Server-state store carries `status: idle/loading/ready/error`; fresh DB has **zero** history snapshots (verified) |
| UI-08 | Values computed in browser from stream + `GET /api/portfolio`, refetched after trade/chat/reset | Pattern 4 `derivePortfolio()` mirroring backend valuation formulas (verified in `valuation.py`) |
| UI-09 | `prefers-reduced-motion` | CSS `@media (prefers-reduced-motion: reduce)` overrides + Tailwind `motion-reduce:`; flash keeps color without fade |
| MKT-01 | Watchlist rows: symbol, price, daily change %, sparkline | Watchlist order from `GET /api/watchlist` (SSE is alphabetical); Sparkline SVG path pattern |
| MKT-02 | Flash on displayed-price change only; never first paint/reconnect; restarts reliably | Pattern 3 (effect-based, epoch-aware, imperative class restart); lint rule constraints |
| MKT-03 | Add (client validation, inline server errors) and remove | Duplicate add returns 200 with the entry (verified), so detect duplicates client-side; DELETE returns 204 with no body |
| MKT-04 | Click selects; main chart since page load, time axis, animation off, warming-up state; default selection | Recharts `AreaChart` numeric X axis; selection store; warming state when < 2 points |
| PFUI-01 | Treemap sized by weight, colored by P&L, stable layout, labels, tooltip, empty state | Pattern 5 (frozen size snapshot + live color); `Treemap content` renderer (Context7) |
| PFUI-02 | P&L chart true time scale, live last point, refetch after changes and every 60 s | XAxis `type="number"` + `domain={['dataMin','dataMax']}` (Context7); gap nulls; live tail throttled |
| PFUI-03 | Positions table live, empty state, click selects | Server order is **sorted by ticker** (verified `valuation.py:101`); live values via `useLivePortfolio` |
| PFUI-04 | Trade bar: green Buy / red Sell, client validation, in-flight lock, success confirm, inline server errors | Quantity must be sent as a JSON **number** (a string gives 422, verified); 4-dp rule; server `detail` verbatim |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- **Tech stack fixed by PLAN.md:** Next.js static export with TypeScript, Tailwind, Recharts, EventSource SSE. FastAPI serves the export on port 8000, single origin. No CORS configuration (PLAN §10 "All API calls go to the same origin").
- **Contract:** API shapes, status codes and trade rules follow PLAN.md exactly. They are the shared contract with the E2E tests. Ground the frontend in the as-built backend (`backend/app/api/*`).
- **Directory boundaries (PLAN §4):** `frontend/` is self-contained and knows nothing about Python. Unit tests live inside `frontend/`. Playwright lives in `test/` (Phase 4).
- **Security:** the app has no login. Publish only on `127.0.0.1`. Every state-changing request must pass the D-01 same-origin guard (`backend/app/api/deps.py`).
- **Single uvicorn worker.** Do not add backend workers to make dev easier.
- **GSD workflow enforcement:** file changes happen inside `/gsd-execute-phase` plans.
- **PLAN §10 technical notes are binding:** `EventSource` for SSE; Recharts for the main chart, P&L chart and treemap; sparklines as plain SVG paths; a ~600-point ring buffer shared by sparklines and the main chart; browser-side valuation; refetch the portfolio after each trade, chat action and reset; the P&L chart appends the live total; flash only when the price differs from the last one received (refined by MKT-02 to the displayed price); Tailwind with a custom dark theme.
- **Python conventions** (module docstrings, `log` logger, ruff) apply only if a plan touches `backend/`. This phase should need no backend changes.

## Standard Stack

All versions read from the npm registry this session (2026-12-15) [VERIFIED: npm registry]. Each package was also confirmed against official docs or Context7 where noted.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| next | 16.5.1 (engines `>=20.9.0`) | App Router, `output: 'export'` for builds | Fixed by PLAN. Static export to `out/` verified by a throwaway build this session |
| react / react-dom | 19.3.1 | UI runtime | Installed by Next 16; every library below accepts `^19` |
| typescript | ^5 (5.9.3), **not** 7.x | Type checking | `eslint-config-next@16.5.1` peer is `typescript >=4.8.4 <6.1.0` [VERIFIED: npm view] |
| tailwindcss + @tailwindcss/turbopack | 4.3.x (scaffold writes exact `4.3.3`; latest 4.3.5) | CSS-first theme via `@theme` in `app/globals.css` | `create-next-app@16.5.1` with the Turbopack bundler adds a `turbopack.rules['*.css']` loader `@tailwindcss/turbopack` [VERIFIED: create-next-app tarball]. Bump both to 4.3.5 together |
| recharts | 3.11.3 (peer `react-is`) | Main chart, P&L chart, treemap | Fixed by PLAN. `responsive` prop replaces `ResponsiveContainer`; `Treemap` `content` renderer; `isAnimationActive` defaults to `"auto"` [CITED: recharts.github.io/en-US/api/Treemap] |
| zustand | 5.1.0 | External live-price store + small server-state store | `createStore` (vanilla) + `useStore(store, selector)`, built on `useSyncExternalStore` [CITED: github.com/pmndrs/zustand README, src/react.ts] |
| geist | 1.10.0 (peer `next >=13.2.0`) | Geist Sans/Mono, bundled locally | `geist/font/sans` = `localFont({ variable: "--font-geist-sans" })`, `geist/font/mono` = `--font-geist-mono` [VERIFIED: package dist/sans.js, dist/mono.js] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| lucide-react | 1.91.0 (pin; 1.92.0 was published 2026-12-15T06:13Z, < 1 day old) | Icons | Always. Pin the slightly older release for supply-chain hygiene |
| clsx | 2.1.1 | Conditional classes | `cn()` helper |
| tailwind-merge | 3.7.3 | Resolve class conflicts in primitives | `cn()` helper (UI-SPEC mandates it) |
| vitest | 5.1.2 (node `^22.12 \|\| ^24 \|\| >=26`) | Unit tests | TEST-02 groundwork; runs on local Node 22.15.0 |
| vite | ^8.4.3 | Peer of `@vitejs/plugin-react@6.3.1` (`vite ^8`) | Install explicitly |
| @vitejs/plugin-react | 6.3.1 | JSX in tests | — |
| vite-tsconfig-paths | 6.1.1 | `@/*` alias in tests | — |
| jsdom | **29.1.1** (engines `^20.19 \|\| ^22.13 \|\| >=24`) | DOM for tests | **Not 31.3.0**: jsdom 31 needs Node `^22.22.2`, and local Node is 22.15.0 [VERIFIED: npm view engines; `node --version`] |
| @testing-library/react / dom / user-event / jest-dom | 16.3.3 / 10.4.2 / 14.6.15 / 8.0.0 | Component tests | jest-dom 8 peer `vitest >=5 <6`; import `@testing-library/jest-dom/vitest` |
| eslint + eslint-config-next | ^10 / 16.5.1 | Lint (scaffolded) | Enables `eslint-plugin-react-hooks@^7.1` **recommended**, which includes the compiler rules as errors (see Pitfall 1) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Zustand vanilla store | Hand-written `useSyncExternalStore` store | Same isolation and zero dependencies, but more code for agents to get right (subscription cleanup, snapshot identity). Zustand is ~1 KB and is the same primitive underneath |
| Hand-written server-state store + action helpers | TanStack Query 5.108.7 | Gives caching and `refetchInterval`, but its defaults fight this app: 3 retries delay the error states, window-focus refetch adds traffic, staleness logic fights the explicit refetch rule. It would also need a Provider. Six endpoints with an explicit refetch map don't justify it |
| Native `<dialog>` for Reset | Radix / shadcn Dialog | UI-SPEC says `Tool: none`. `showModal()` gives an inert background and Esc for free |
| `color-mix(in oklab, …)` for heat fills | Hand-rolled OKLab interpolation, or `culori` | `color-mix` needs no math and no dependency. A ~25-line pure OKLab lerp is the fallback if a test needs computed hex values |

**Installation (from repo root; run outside the sandbox or with `npm_config_cache=$TMPDIR/npm-cache`):**
```bash
npx create-next-app@16.5.1 frontend --ts --app --tailwind --eslint --no-src-dir \
  --import-alias "@/*" --use-npm --no-react-compiler --agents-md --disable-git
cd frontend
npm install recharts@3.11.3 zustand@5.1.0 geist@1.10.0 lucide-react@1.91.0 clsx@2.1.1 tailwind-merge@3.7.3
npm install -D tailwindcss@4.3.5 @tailwindcss/turbopack@4.3.5 \
  vitest@5.1.2 vite@^8.4.3 @vitejs/plugin-react@6.3.1 vite-tsconfig-paths@6.1.1 jsdom@29.1.1 \
  @testing-library/react@16.3.3 @testing-library/dom@10.4.2 @testing-library/jest-dom@8.0.0 \
  @testing-library/user-event@14.6.15
```
The `create-next-app` flags were read from the `create-next-app@16.5.1` tarball this session. They include `--no-react-compiler`, `--agents-md`/`--no-agents-md`, `--no-src-dir`, `--disable-git` and `--yes` [VERIFIED].

## Package Legitimacy Audit

The `gsd-tools package-legitimacy check` seam returned `SUS` for every package, with all signals `null` (`exists: null`, `publishedAt: null`). Its registry lookup failed inside the sandbox, so that verdict is **no observation**, not a finding. The signals below were collected directly from `registry.npmjs.org` and `api.npmjs.org` this session.

| Package | Registry | Age | Downloads (last wk) | Source Repo | postinstall | Verdict | Disposition |
|---------|----------|-----|---------------------|-------------|-------------|---------|-------------|
| next | npm | 15 yrs | 95.3M | vercel/next.js | none | OK (manual) | Approved |
| react / react-dom | npm | 15 / 12 yrs | 295M / 280M | github.com/react/react | none | OK (manual) | Approved |
| typescript | npm | 14 yrs | 489M | microsoft/TypeScript | none | OK (manual) | Approved (^5 only) |
| tailwindcss / @tailwindcss/postcss | npm | 9 / 2.9 yrs | 201M / 62M | tailwindlabs/tailwindcss | none | OK (manual) | Approved |
| @tailwindcss/turbopack | npm | stable since 4.3.3 (2026-07-31) | not measured | tailwindlabs (scaffolded by create-next-app) | none observed | OK (manual) | Approved |
| recharts | npm | 11 yrs | 72.9M | recharts/recharts | none | OK (manual) | Approved |
| zustand | npm | 7.7 yrs | 103M | pmndrs/zustand | none | OK (manual) | Approved |
| geist | npm | 11 yrs (name) | 4.35M | vercel/geist-font | none | OK (manual) | Approved |
| lucide-react | npm | 6 yrs | 152M | lucide-icons/lucide | none | OK (manual) | Approved, pin 1.91.0 |
| clsx / tailwind-merge | npm | 8 / 5.4 yrs | 188M / 126M | lukeed/clsx, dcastil/tailwind-merge | none | OK (manual) | Approved |
| vitest / vite / @vitejs/plugin-react / vite-tsconfig-paths | npm | 5 / 6.7 / 5.2 / 6.4 yrs | 209M / 317M / 156M / 29M | vitest-dev, vitejs, aleclarson | none | OK (manual) | Approved |
| jsdom | npm | 15 yrs | 178M | jsdom/jsdom | none | OK (manual) | Approved, pin 29.1.1 |
| @testing-library/react / dom / jest-dom / user-event | npm | 7.5 yrs | 109M / 135M / 109M / 102M | testing-library/* | none | OK (manual) | Approved |
| eslint-config-next | npm | 11 yrs | 46M | vercel/next.js | none | OK (manual) | Approved (scaffolded) |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none on real signals. The seam's SUS verdicts come from a failed lookup, not from evidence. If the planner wants the seam's verdict on record, rerun `gsd-tools query package-legitimacy check` outside the sandbox before the install task.

## Architecture Patterns

### System Architecture Diagram

```
             Simulator / Massive poller
                       │ (writes, version++)
                       ▼
               PriceCache (backend memory)
                       │ version change → one full-state event (sorted by ticker)
                       ▼
       GET /api/stream/prices  ── "retry: 2000", data: {"prices":[...]} ──┐
                                                                         │ SSE (same origin in prod;
                                                                         │  via Next dev rewrite in dev)
 Browser ────────────────────────────────────────────────────────────────▼─────────────────────
   priceStream (ref-counted EventSource singleton, opened in useEffect)
     ├─ onopen ─────► status=connected, epoch++  (next event = baseline, no flash)
     ├─ onerror ────► readyState CONNECTING → status=reconnecting (browser auto-retry)
     │                readyState CLOSED     → status=disconnected → manual backoff 1→2→4→8→15 s → new EventSource
     └─ onmessage ──► applyEvent(rows):
                        for each row: unchanged (same ts+price)? reuse object : new object + ringBuffer(t).push(ts, price)
                        marketStore.setState({prices, tick}) ONCE
                                  │
         ┌────────────────────────┼──────────────────────────────────────────────┐
         ▼ usePrice(t)            ▼ usePrice(selected)               ▼ useLivePortfolio()
   WatchlistRow(t): FlashPrice,   MainChart: AreaChart from          accountStore.portfolio (cash, qty, avg)
   ChangeChip, Sparkline(buffer)  ring buffer (animation off)          + live prices → derivePortfolio()
                                                                       ├─ Header (total/cash/P&L)
                                                                       ├─ PositionsTable (rows)
                                                                       ├─ Heatmap (sizes frozen ≤ every 5 s; colors ~1 Hz)
                                                                       └─ PnlChart live tail (~1 Hz)

 User action (TradeBar / Add / Remove / Reset)
   → lib/account/actions.ts: apiFetch POST/DELETE (same origin; D-01 guard passes)
       ├─ 2xx → refetch portfolio / watchlist / history as mapped → toast → return {changedTickers}
       └─ 4xx/5xx → ApiError(status, detail) → inline message (detail verbatim)
   accountStore also refetches history every 60 s
```

### Recommended Project Structure (resolves Open Decision 12: **no `src/`**, matches UI-SPEC paths)
```
frontend/
├── AGENTS.md                 # generated by create-next-app/`next dev`; commit it (points agents to node_modules/next/dist/docs)
├── next.config.ts            # export for build; rewrites + compress:false for dev
├── vitest.config.mts, vitest.setup.ts
├── app/
│   ├── layout.tsx            # fonts (geist), <html className="dark">, metadata
│   ├── page.tsx              # 'use client' → <Workstation/>
│   └── globals.css           # @import "tailwindcss"; @theme tokens; keyframes; reduced-motion overrides
├── components/               # UI-SPEC primitives: Panel, Button, IconButton, Input, FlashPrice, ChangeChip,
│                             #   Sparkline, Skeleton, PanelState, StatusDot, Toaster/Toast, Dialog
├── features/
│   ├── header/  watchlist/  chart/  trade/  heatmap/  pnl/  positions/  reset/
│   └── Workstation.tsx       # grid shell incl. <aside data-slot="chat" data-testid="chat-slot"/>
├── lib/
│   ├── api/        client.ts (apiFetch, ApiError), endpoints.ts, types.ts (as-built shapes)
│   ├── market/     ringBuffer.ts, marketStore.ts, priceStream.ts
│   ├── account/    accountStore.ts (portfolio/watchlist/history + status), actions.ts (mutate→refetch→changedTickers)
│   ├── portfolio/  derive.ts (pure valuation, null-propagating)
│   ├── ui/         selectionStore.ts, toastStore.ts
│   ├── format.ts   tickers.ts (regex + normalize)   heat.ts (P&L% → fill)   cn.ts
└── hooks/          useLivePortfolio.ts, useThrottled.ts, usePrefersReducedMotion.ts
```

### Pattern 1: Live price store outside React (UI-03)
**What:** A vanilla Zustand store holds `prices: Record<string, PriceRow>`, `status` and `epoch`. Ring buffers are a module-level `Map<string, RingBuffer>`, mutable and non-reactive.
**Rules:**
- Call `setState` exactly once per SSE event.
- Reuse a ticker's row object when its `timestamp` and `price` are unchanged.
- Push to a ring buffer only when that ticker's `timestamp` changed.
- Every selector returns a primitive or a stable reference. Use `useShallow` for derived arrays.
```ts
// lib/market/marketStore.ts — Source: Zustand README (vanilla createStore + useStore)
import { createStore, useStore } from "zustand";
export type PriceRow = { ticker: string; price: number; previous_price: number;
  reference_price: number; direction: "up" | "down" | "flat"; timestamp: string };
export type ConnStatus = "connecting" | "connected" | "reconnecting" | "disconnected";
type MarketState = { prices: Record<string, PriceRow>; status: ConnStatus; epoch: number; tick: number };
export const marketStore = createStore<MarketState>()(() => ({ prices: {}, status: "connecting", epoch: 0, tick: 0 }));
export const usePrice = (t: string) => useStore(marketStore, (s) => s.prices[t]);
export const useConnStatus = () => useStore(marketStore, (s) => s.status);

export function applyEvent(rows: PriceRow[]) {
  const prev = marketStore.getState().prices;
  const next: Record<string, PriceRow> = {};
  let changed = Object.keys(prev).length !== rows.length;
  for (const row of rows) {
    const old = prev[row.ticker];
    if (old && old.timestamp === row.timestamp && old.price === row.price) { next[row.ticker] = old; continue; }
    next[row.ticker] = row; changed = true;
    if (!old || old.timestamp !== row.timestamp) bufferFor(row.ticker).push(Date.parse(row.timestamp), row.price);
  }
  if (changed) marketStore.setState((s) => ({ prices: next, tick: s.tick + 1 }));
}
```
The wire field names are quoted from `backend/app/market/models.py:39-46` (read this session):
```
"ticker": self.ticker, "price": round(self.price, 2), "previous_price": round(self.previous_price, 2),
"reference_price": round(self.reference_price, 2), "direction": self.direction, "timestamp": format_timestamp(self.timestamp),
```
The `direction` literal is quoted from `models.py:8`: `Direction = Literal["up", "down", "flat"]`.

### Pattern 2: Connection status machine with manual backoff (UI-04, UI-05)
```ts
// lib/market/priceStream.ts — ref-counted; created only inside useEffect (never at module scope)
let es: EventSource | null = null, refs = 0, retryTimer: ReturnType<typeof setTimeout> | undefined, attempt = 0;
function open() {
  es = new EventSource("/api/stream/prices");
  es.onopen = () => { attempt = 0; marketStore.setState((s) => ({ status: "connected", epoch: s.epoch + 1 })); };
  es.onmessage = (e) => { try { applyEvent(JSON.parse(e.data).prices); } catch { /* ignore malformed */ } };
  es.onerror = () => {
    if (es?.readyState === EventSource.CONNECTING) { marketStore.setState({ status: "reconnecting" }); return; }
    // CLOSED: the browser gave up (non-200 or wrong content type) — retry ourselves
    es?.close(); es = null; marketStore.setState({ status: "disconnected" });
    const delay = Math.min(15_000, 1_000 * 2 ** attempt++);
    retryTimer = setTimeout(() => { if (refs > 0) open(); }, delay);
  };
}
export function connectPrices(): () => void {
  if (refs++ === 0) open();
  return () => { if (--refs === 0) { clearTimeout(retryTimer); es?.close(); es = null; } };
}
```
- **Why both branches matter (verified this session).** In production FastAPI serves the page. A stopped backend then refuses the connection, which is a network error: `EventSource` stays `CONNECTING` and retries after the server's `retry: 2000`. In dev, the Next proxy answers a stopped backend with `HTTP/1.1 500 Internal Server Error` (`text/plain`). That non-200 makes `EventSource` go `CLOSED` permanently, so only the manual backoff recovers.
- **Open Decision 9 (stale stream): adopt NO silence-based rule.** `EventSource` never surfaces keep-alive comments. In Massive EOD mode the backend refreshes every `eod_refresh: float = 3600.0` (`backend/app/market/massive_source.py:107`, returned as the next delay at line 205), so data events can legitimately be an hour apart. Any silence threshold would falsely show "Delayed" or loop reconnects. The yellow dot means `readyState === CONNECTING` only. The UI-SPEC "Delayed" label is therefore unused.

### Pattern 3: FlashPrice that satisfies the React Compiler lint rules (MKT-02)
`react-hooks/refs` (an error under eslint-config-next 16.5.1) forbids reading or writing `ref.current` during render. `set-state-in-effect` forbids synchronous `setState` in an effect. So compare and restart inside `useLayoutEffect` with imperative DOM class toggling. Use no state.
```tsx
// components/FlashPrice.tsx
"use client";
export function FlashPrice({ ticker, value, testId }: { ticker: string; value: number | null; testId?: string }) {
  const text = value == null ? "—" : formatPrice(value);
  const epoch = useStore(marketStore, (s) => s.epoch);
  const status = useConnStatus();
  const el = useRef<HTMLSpanElement>(null);
  const last = useRef<{ text: string | null; epoch: number }>({ text: null, epoch });
  useLayoutEffect(() => {
    const prev = last.current;
    last.current = { text: value == null ? null : text, epoch };
    if (value == null || prev.text == null || prev.epoch !== epoch || status !== "connected") return; // first paint / reconnect / paused
    if (prev.text === text) return;                                     // same displayed price → no flash
    const dir = value > parsePrice(prev.text) ? "flash-up" : "flash-down";
    const node = el.current!; node.classList.remove("flash-up", "flash-down");
    void node.offsetWidth;                                               // reflow → restarts the keyframe
    node.classList.add(dir);
  }, [text, epoch, value, status]);
  return <span ref={el} data-testid={testId} className="tabular-nums rounded-sm"
    onAnimationEnd={(e) => e.currentTarget.classList.remove("flash-up", "flash-down")}>{text}</span>;
}
```
- Compare prices numerically from the stored previous value. Keep the numeric value in the ref instead of `parsePrice`; the snippet abbreviates this.
- Remove the class on `animationend`. Use no `setTimeout`, so a newer flash is never cut short.
- Under reduced motion the keyframe is replaced by a 500 ms `steps(1, end)` animation that holds full alpha. `animationend` still fires, so the same code path works.

### Pattern 4: Browser-side valuation that mirrors the backend (UI-08)
These formulas are read from `backend/app/services/valuation.py:73-84` (this session):
```
market_value = _money(quantity * current)
pnl = market_value - _money(quantity * avg_cost)
percent = _money((current - avg_cost) / avg_cost * 100) if avg_cost else None
```
Lines 104-105 null the totals: `if market_value is None or pnl is None: total = pnl_total = None`.

`derivePortfolio(cash, positions, prices)` in `lib/portfolio/derive.ts` must follow these rules:
- Use the live SSE price for each position. Fall back to the API's `current_price`. If both are missing, the price is null.
- Do the math in integer cents: `Math.round(q * p * 100)`.
- One null position makes both `total_value` and `unrealized_pnl` null, never 0.
- With no positions, the total equals the cash.

`useLivePortfolio()` subscribes with `useShallow` to the prices of held tickers only.

### Pattern 5: Stable treemap (PFUI-01)
Split **layout** from **color**:
- `sizes`: a `Record<ticker, marketValue>` snapshot. Recompute it only when the positions set changes (after a refetch) or on a 5 s interval.
- `pnlPct` per ticker: updated at ~1 Hz.

Give `Treemap` `data={tickers.map(t => ({ name: t, size: sizes[t], pnlPct: live[t] }))}` with `dataKey="size"` and `isAnimationActive={false}`. Identical sizes give an identical squarified layout, so tiles cannot reorder between ticks. The `content` renderer receives `x, y, width, height, name` and the data fields as `TreemapNode` [CITED: recharts.github.io/en-US/examples/CustomContentTreemap]. It returns SVG only (`<g><rect/><text/></g>`). An HTML element inside the SVG triggers React DOM warnings [CITED: recharts Treemap `content` docs]. Use `nodeGap={2}` (Recharts ≥ 3.9) for the 2 px tile gap.

### Pattern 6: Account store + action helpers (Phase 3 hook)
```ts
// lib/account/actions.ts — each helper returns the tickers it changed (for Phase 3's "AI did this" glow)
export async function trade(req: { ticker: string; side: "buy" | "sell"; quantity: number }) {
  const res = await api.postTrade(req);                         // throws ApiError(status, detail)
  await Promise.all([account.refreshPortfolio(), account.refreshHistory()]);
  return { result: res, changedTickers: [res.ticker] };
}
// refresh map: trade → portfolio, history | add/remove → watchlist (+portfolio if held) | reset → portfolio, watchlist, history
```
`accountStore` holds `{ data, status: 'loading'|'ready'|'error', error }` per resource. A refetch after a mutation keeps the stale data visible (no skeleton flash). History also refreshes every 60 s from one `setInterval` that the Workstation owns.

### Anti-Patterns to Avoid
- **`output: 'export'` together with `rewrites` in one config.** The bundled Next docs say that using rewrites with an export config "with `next dev` will result in an error". Make the two configs conditional on `NODE_ENV`.
- **Watchlist rows built from SSE order.** SSE rows are sorted by ticker (`format_prices_event` uses `sorted(prices.items())`, `stream.py:29`). Watchlist order must come from `GET /api/watchlist`.
- **Reading or mutating ring buffers or refs during render, or calling `Date.now()` in render.** This is a lint error under react-hooks 7. In a static export it is also a hydration mismatch risk.
- **Importing `geist` or anything from `next/font` outside `app/layout.tsx`.** `next/font/local` is a compiler transform and fails under Vitest.
- **Calling `res.json()` on the 204 from `DELETE /api/watchlist/{ticker}`.**

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Store subscription + selector equality | Custom pub/sub with `useState` fan-out | Zustand `createStore` + `useStore(store, selector)` + `useShallow` | Tearing-safe via `useSyncExternalStore`; selector identity rules are already solved |
| Chart axes, scales, tooltips, crosshair, treemap squarify | D3 by hand or canvas | Recharts 3 (`AreaChart`, `XAxis type="number"`, `Treemap content`) | PLAN fixes Recharts; it handles axis tick generation and hit-testing |
| Number/currency/percent/time formatting | String concatenation, `toFixed` everywhere | `Intl.NumberFormat` / `Intl.DateTimeFormat`, cached at module scope | Locale grouping, `signDisplay`, rounding; built-in |
| Modal focus trap + inert background + Esc | Custom focus-trap code | Native `<dialog>` + `showModal()`, `onCancel` to block Esc while in flight | Built into the platform |
| Color interpolation in OKLab | Matrix math | CSS `color-mix(in oklab, var(--color-heat-up) N%, var(--color-heat-0))` as the SVG `style.fill` | One line, no dependency |
| Class merging in primitives | String concatenation | `clsx` + `tailwind-merge` (`cn()`) | UI-SPEC mandates it |
| SSE reconnection on network errors | A custom fetch-stream reader | Native `EventSource` auto-retry, plus manual backoff only for `CLOSED` | PLAN §6/§10 specify `EventSource` |

**Key insight:** the hard parts here are render isolation and flash correctness, not widgets. Spend the custom code on `applyEvent`, `FlashPrice` and `derivePortfolio`, and test those three units hard.

## Common Pitfalls

### Pitfall 1: React Compiler lint rules reject the "obvious" flash and buffer code
**What goes wrong:** `npm run lint` fails with `react-hooks/refs` ("Validates correct usage of refs, not reading/writing during render"), `react-hooks/purity` or `react-hooks/set-state-in-effect`.
**Why it happens:** `eslint-config-next@16.5.1` spreads `eslint-plugin-react-hooks.configs.recommended.rules`. Version 7.1.1 marks `refs`, `purity`, `set-state-in-effect`, `set-state-in-render` and `immutability` as `preset: Recommended` with `ErrorSeverity.Error` [VERIFIED: eslint-config-next dist/index.js; eslint-plugin-react-hooks 7.1.1 production build].
**How to avoid:** Use Pattern 3. Refs are touched only in effects and handlers. Time comes from SSE timestamps or effect-time `Date.now()`. Derived data uses `useMemo` keyed on store values. Do not disable the rules globally.
**Warning signs:** a lint failure on `ref.current` in a component body.

### Pitfall 2: SSE through the Next dev proxy stalls in the browser
**What goes wrong:** In `next dev`, prices never arrive or arrive in large bursts. The dot shows "Live" but nothing moves.
**Why it happens (verified this session):** Next's dev server gzip-compresses the proxied `text/event-stream` when the client sends `Accept-Encoding: gzip`. Browsers always do. With `curl -H 'Accept-Encoding: gzip'` through the rewrite, only a 10-byte gzip header arrived in 5 s. Without that header, events arrived every ~0.51 s.
**How to avoid:** Set `compress: false` in the dev branch of `next.config.ts`. With it, a gzip-accepting client received events at 0.000, 0.098, 0.611, 1.124, … s and no `Content-Encoding` header [VERIFIED: local spike against the real backend].
**Warning signs:** `Content-Encoding: gzip` on `/api/stream/prices` in DevTools.

### Pitfall 3: Every write is rejected with 403 in dev
**What goes wrong:** In dev, trade, add, remove and reset all return `{"detail":"Cross-origin request rejected"}`.
**Why it happens:** The browser's Origin is `http://localhost:3000`, but the proxied request reaches FastAPI with a different Host. `require_same_origin` (`backend/app/api/deps.py:45-62`) allows only same-host origins or exact entries in `FINALLY_ALLOWED_ORIGINS` (line 20: `ALLOWED_ORIGINS_ENV = "FINALLY_ALLOWED_ORIGINS"`).
**How to avoid:** Run the dev backend with `FINALLY_ALLOWED_ORIGINS=http://localhost:3000`. This was verified: with the variable set, the proxied POST returned 200 with a fill. Document it in `frontend/README` and in the dev script. Never add CORS middleware.
**Warning signs:** 403 on POSTs only in dev, while GETs work.

### Pitfall 4: Quantity sent as a string
**What goes wrong:** Every trade returns 422 `{"detail":"quantity: Input should be a valid number"}` (verified).
**Why it happens:** `TradeRequest.quantity` is `Field(gt=0, le=MAX_QUANTITY, allow_inf_nan=False, strict=True)` (`backend/app/api/schemas.py:26`). Strict mode rejects the string `"1"`.
**How to avoid:** Validate the input text with `^\d+(\.\d{1,4})?$` (this also rejects `1e3` and `0x10`). Then send `Number(text)`. The server's own message for > 4 dp is `"quantity: Quantity can have at most 4 decimal places"` (verified). Show the server `detail` verbatim.

### Pitfall 5: Flash fires on reconnect, first paint, or never restarts
**What goes wrong:** The whole grid strobes on connect or after a backend restart. Two quick up-ticks show one flash.
**How to avoid:** Use the epoch from `onopen` (Pattern 2), compare displayed strings (Pattern 3), pause while not `connected` (UI-SPEC), restart with a reflow, and clear on `animationend`. Unit-test with a fake `EventSource`: initial snapshot → no class; same rounded price → no class; up → `flash-up`; two ups → animation restarted twice; reopen + snapshot → no class.

### Pitfall 6: Fresh database has zero history snapshots
**What goes wrong:** The P&L chart crashes or shows "Couldn't load portfolio history" on first launch.
**Why it happens (verified):** On a fresh DB, `GET /api/portfolio/history` returns `{"snapshots":[]}`. The recorder runs with `run_immediately=False` every 60 s (`backend/app/main.py:76`). After a reset there is exactly one snapshot.
**How to avoid:** Treat 0 snapshots like the UI-SPEC "≤ 1 stored snapshot" case: render the caption "History builds every minute." and the live point. See Open Question 1 for line rendering with a single point.

### Pitfall 7: Sign and negative-zero formatting
**What goes wrong:** `−$0.00` or `-0.00%` appears. Hyphen-minus appears instead of U+2212.
**How to avoid:** Format with `signDisplay: 'exceptZero'`, then `.replace('-', '−')`. Normalize `Object.is(x, -0) || Math.abs(x) < 0.005 → 0` for money (0.00005 for 4-dp percents) before formatting. Unit-test -0.004, 0, 0.004 and -12.4.

### Pitfall 8: `next/font`, `window` or `matchMedia` during prerender
**What goes wrong:** `next build` fails with "window is not defined", or a hydration mismatch warning appears.
**Why it happens:** `output: 'export'` prerenders `page.tsx` at build time, client components included.
**How to avoid:** Initial render has no data and shows skeletons. Open `EventSource` and read `matchMedia` only in effects (or `useSyncExternalStore` with a server snapshot). Never call `Date.now()` in render.

### Pitfall 9: jsdom gaps break component tests
**What goes wrong:** Tests throw `EventSource is not defined`, `ResizeObserver is not defined` (Recharts `responsive`), `matchMedia is not a function`, or `showModal is not a function`.
**How to avoid:** `vitest.setup.ts` installs these stubs:
- a controllable `FakeEventSource` with `emitOpen`, `emitMessage`, `emitError(readyState)`
- a no-op `ResizeObserver`
- a `matchMedia` stub
- `HTMLDialogElement.prototype.showModal`/`close` shims

Assert `data-state` and `data-testid` attributes, not SVG geometry (charts render at 0×0 in jsdom). The `EventSource`, `ResizeObserver` and `matchMedia` gaps were stated by STACK.md. The `showModal` gap is [ASSUMED] and should be confirmed by the first dialog test.

### Pitfall 10: Client ticker regex stricter than the server's
**What goes wrong:** A valid server ticker such as `BRK.AB` is rejected in the UI.
**Why it happens:** The server pattern is `_TICKER_RE = re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")` (`backend/app/market/tickers.py:6`). UI-SPEC says `^[A-Z]{1,5}(\.[A-Z])?$` with `maxLength` 7.
**How to avoid:** Use `^[A-Z]{1,5}(\.[A-Z]{1,2})?$` with `maxLength` 8 (see Assumptions A1). Normalize with trim + uppercase, as the server does.

### Pitfall 11: Duplicate add looks like success
**Why it happens (verified):** `POST /api/watchlist` for a ticker already present returns 200 with the same entry. There is no duplicate flag (`Portfolio.add_to_watchlist`, `backend/app/services/portfolio.py:255-264`).
**How to avoid:** Check the normalized ticker against the current `accountStore.watchlist` **before** posting. On a hit, show the muted notice "AAPL is already on your watchlist.", scroll to the row and apply the 1.5 s accent highlight, with no request.

### Pitfall 12: Recharts re-render cost at 2 Hz (spike required)
**What goes wrong:** The main chart (600 points) or the treemap costs more than 16 ms per commit, and flashes stutter.
**How to avoid:**
- `isAnimationActive={false}`, `dot={false}` and memoized data keyed on the selected ticker's row object.
- Treemap and P&L tail throttled to ~1 Hz; treemap sizes ≤ every 5 s.
- Measure with `<Profiler>` or React DevTools at 2 Hz. Reasonable gate: median commit < 8 ms for MainChart, and the watchlist row commit < 1 ms. If MainChart exceeds the budget, throttle it to 1 Hz before anything else. [ASSUMED thresholds]

### Pitfall 13: The sandbox blocks npm's cache and local ports
**What goes wrong:** Inside the agent sandbox, `npm install` fails with `EPERM … ~/.npm/_cacache` ("root-owned files", which is misleading), and `uvicorn`/`next dev` fail with `bind … operation not permitted`.
**How to avoid:** Export `npm_config_cache=$TMPDIR/npm-cache` for installs. Run dev servers and smoke checks with sandbox approval, or set `sandbox.network.allowLocalBinding: true` [VERIFIED: observed this session].

## Code Examples

### `next.config.ts` (dev proxy + export build; both branches verified with a throwaway app this session)
```ts
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const api = process.env.FINALLY_API_ORIGIN ?? "http://127.0.0.1:8000";
const tailwind = { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } }; // as scaffolded

const nextConfig: NextConfig = isDev
  ? {
      turbopack: tailwind,
      compress: false, // gzip buffers the proxied SSE stream (verified)
      async rewrites() { return [{ source: "/api/:path*", destination: `${api}/api/:path*` }]; },
    }
  : { turbopack: tailwind, output: "export", images: { unoptimized: true } };

export default nextConfig;
```
`next build` with this shape produced `out/index.html`, `out/404.html` and `out/_next/static/…`. The backend auto-serves `frontend/out` through `resolve_static_dir()` (`backend/app/main.py:37-45`, candidate `_BACKEND_ROOT.parent / "frontend" / "out"`) and `app.frontend("/", directory=…)` (line 110).

**Dev loop (two terminals):**
```bash
cd backend && FINALLY_ALLOWED_ORIGINS=http://localhost:3000 uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
cd frontend && npm run dev            # http://localhost:3000
# Production-faithful check: cd frontend && npm run build && open http://127.0.0.1:8000 (backend restarted)
```
Note: `create_app()` checks the frontend directory once at startup (`main.py:97-98`). Restart the backend after the first `npm run build`.

### API client (as-built error contract)
```ts
// lib/api/client.ts
export class ApiError extends Error { constructor(public status: number, public detail: string) { super(detail); } }
export const NETWORK_ERROR = "Couldn't reach the server. Check that FinAlly is running and try again.";
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  } catch { throw new ApiError(0, NETWORK_ERROR); }
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);           // dev proxy 500 is text/plain
  if (!res.ok) throw new ApiError(res.status, typeof body?.detail === "string" ? body.detail : NETWORK_ERROR);
  return body as T;
}
```
These as-built shapes were verified by live calls this session (keys quoted verbatim):
- `GET /api/portfolio` → `{"cash_balance":10000.0,"total_value":10000.0,"unrealized_pnl":0.0,"positions":[]}`. Position keys come from `valuation.py:63-70`: `"ticker"`, `"quantity"`, `"avg_cost"`, `"current_price"`, `"market_value"`, `"unrealized_pnl"`, `"unrealized_pnl_percent"`.
- `POST /api/portfolio/trade` → `{"ticker":"AAPL","side":"buy","quantity":1.0,"price":189.84,"executed_at":"2026-12-15T18:07:21Z","cash_balance":9810.16}`
- `GET /api/watchlist` → `{"tickers":[{"ticker":"AAPL","price":190.09,"previous_price":190.12,"reference_price":190.0}, …]}`. A Massive ticker not yet polled has all three prices `null` (`portfolio.py:276-283`).
- `GET /api/portfolio/history` → `{"snapshots":[{"total_value":10000.0,"recorded_at":"2026-12-15T18:06:10Z"}]}`. `recorded_at` has second precision (`utc_now_iso`, `database/__init__.py:44-46`). The SSE `timestamp` has millisecond precision.
- Errors: `{"detail":"Insufficient shares"}` (400), `{"detail":"ticker: Invalid ticker: 'BAD1'"}` (422), `{"detail":"Not Found"}` (404 for unknown `/api/*`), `{"detail":"Cross-origin request rejected"}` (403)

### Formatters
```ts
// lib/format.ts — one cached Intl instance each
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd4 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4 });
const sUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", signDisplay: "exceptZero" });
const sPct = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const minus = (s: string) => s.replace("-", "−");
const z = (x: number, eps: number) => (Math.abs(x) < eps ? 0 : x);
export const DASH = "—";
export const formatPrice = (p: number | null) => p == null ? DASH : (p >= 1 ? usd2 : usd4).format(p);
export const formatSignedMoney = (v: number | null) => v == null ? DASH : minus(sUsd.format(z(v, 0.005)));
export const formatSignedPct = (v: number | null) => v == null ? DASH : minus(sPct.format(z(v, 0.005))) + "%";
export const formatQty = (q: number) => qty.format(q);
```

### Vitest config and setup
```ts
// vitest.config.mts — per Next's Vitest guide (STACK.md, Context7 /vercel/next.js)
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
export default defineConfig({ plugins: [tsconfigPaths(), react()],
  test: { environment: "jsdom", setupFiles: ["./vitest.setup.ts"], env: { TZ: "UTC" } } });
```
```ts
// vitest.setup.ts
import "@testing-library/jest-dom/vitest";
// + FakeEventSource (static instances[], emitOpen/emitMessage/emitError), ResizeObserver no-op,
//   window.matchMedia stub, HTMLDialogElement.prototype.showModal/close shims
```
Add `"test": "vitest run"` and `"typecheck": "tsc --noEmit"` scripts.

### Theme tokens (Tailwind 4 CSS-first)
```css
/* app/globals.css — Source: tailwindcss.com docs (theme.mdx, animation.mdx) via Context7 */
@import "tailwindcss";
@theme inline { --font-sans: var(--font-geist-sans); --font-mono: var(--font-geist-mono); }
@theme {
  --color-bg: #0d1117; --color-panel: #161b22; --color-raised: #21262d; --color-overlay: #1c2128;
  --color-border: #30363d; --color-border-strong: #484f58; --color-ink: #e6edf3; --color-ink-muted: #8b949e;
  --color-ink-faint: #6e7681; --color-accent: #ecad0a; --color-primary: #209dd7; --color-submit: #753991;
  --color-up: #26c281; --color-down: #f2545b; --color-warn: #d29922;
  --color-heat-0: #2d333b; --color-heat-up: #17804f; --color-heat-down: #c03a41;
  --radius-sm: 4px; --radius-md: 8px; --radius-lg: 12px;
}
@keyframes flash-up { from { background-color: rgb(38 194 129 / 0.24); } to { background-color: transparent; } }
@keyframes flash-down { from { background-color: rgb(242 84 91 / 0.24); } to { background-color: transparent; } }
.flash-up { animation: flash-up 500ms ease-out; } .flash-down { animation: flash-down 500ms ease-out; }
@media (prefers-reduced-motion: reduce) {
  .flash-up, .flash-down { animation-duration: 500ms; animation-timing-function: steps(1, end); }
  /* + transitions 0ms, pulse/shimmer off (per UI-SPEC Motion) */
}
```
All hex values are copied from the 02-UI-SPEC Color table. `@keyframes` placed outside `@theme` are always emitted [CITED: tailwindcss.com theme.mdx]. The `geist` `.variable` classes go on `<html>` in `layout.tsx`, as in the scaffold.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `ResponsiveContainer` wrapper | `responsive` prop on charts (CSS sizing) | Recharts 3.3 | Drop the wrapper; give the plot a CSS height |
| `tailwind.config.js` + `@tailwind base` | `@import "tailwindcss"` + `@theme` | Tailwind 4 | No JS config; tokens are CSS variables |
| `next/font/google` in the scaffold | `geist` package (`next/font/local`) | — | No network during `next build` (Docker-safe) |
| Recharts `isAnimationActive` default `true` | default `"auto"` (respects reduced motion, off in SSR) | Recharts 3 | Still set `false` on live series |
| react-hooks lint = rules-of-hooks + exhaustive-deps | react-hooks 7 recommended adds compiler rules (`refs`, `purity`, …) | eslint-plugin-react-hooks 7 / eslint-config-next 16 | Ref-during-render patterns are lint errors |
| `next dev` silent about agents | `next dev` writes/maintains `AGENTS.md` (`agentRules`, default on) | Next 16.x | Commit `frontend/AGENTS.md`, or set `agentRules: false`. It points agents to `node_modules/next/dist/docs/` (version-matched docs) |

**Deprecated/outdated:** TypeScript 7 with eslint-config-next 16.5.1 (peer conflict); jsdom 31 on local Node 22.15.0 (engine mismatch).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Client ticker regex should match the server (`{1,2}` suffix letters, `maxLength` 8) rather than the UI-SPEC's single letter and `maxLength` 7 | Pitfall 10 | Low. Either choice is safe; the server stays authoritative. Needs a one-line confirmation because the UI-SPEC is "approved" |
| A2 | Header "Unrealized P&L %" = total unrealized P&L ÷ total cost basis (Σ qty × avg_cost) × 100; `0.00%` with no positions | Pattern 4 | Low. UI-SPEC doesn't define the denominator |
| A3 | jsdom lacks `HTMLDialogElement.showModal` | Pitfall 9 | Low. The first dialog test reveals it |
| A4 | Recharts `Treemap` sizes correctly with `style={{width:'100%', height}}` (or `responsive`) inside a fixed-height panel | Pattern 5 | Medium. Verify in the Recharts spike; fall back to measured width/height props |
| A5 | Profiler thresholds (MainChart median commit < 8 ms; row < 1 ms) are adequate gates | Pitfall 12 | Low. Tune during the spike |
| A6 | `color-mix(in oklab, …)` in an SVG `style.fill` renders in all target browsers | Don't Hand-Roll | Low. Widely supported in evergreen browsers; fallback is a pure OKLab lerp |
| A7 | Native `<dialog>` restores focus to the trigger on close | Don't Hand-Roll | Low. Add an explicit `trigger.focus()` on close to be safe |

## Open Questions (RESOLVED)

All three were resolved during planning; the plan that carries each resolution is named.

1. **P&L chart with fewer than 2 points (0 stored snapshots + live tail)** — RESOLVED
   - What we know: a fresh DB returns `{"snapshots":[]}` for the first ~60 s (verified). UI-SPEC covers "≤ 1 stored snapshot" with "the chart still renders the flat line".
   - What's unclear: how to draw a line from a single point.
   - Recommendation: when the series has fewer than 2 points, add a synthetic leading point at page-load time with the same value. That draws the flat line UI-SPEC describes, with the caption "History builds every minute." Mark the chart `data-points` so E2E can assert on the real count.
   - Resolution: adopted in plan 02-08 (Task 2). With no stored snapshots, `buildPnlSeries` prepends `{ t: firstTickAt, v: liveTotal }` before the live tail, the caption "History builds every minute." shows while 1 or fewer snapshots are stored, and the panel's `data-points` counts only non-null points.
2. **Treemap relayout cadence** — RESOLVED: start at 5 s plus every positions refetch. Finalize from the profiler spike.
   - Resolution: `TREEMAP_RELAYOUT_MS = 5000` lives in `lib/chartTiming.ts` (plan 02-05); plan 02-09's `startHeatLayout` re-lays out only on a portfolio refetch or that interval, never on a price tick; plan 02-10's profiler spike sets the final value (10 s if relayout commits exceed 16 ms) and records the measured medians beside it.
3. **Ring-buffer gaps after reconnect** — RESOLVED: after a backend restart, prices restart from their seeds and sparklines show a cliff. Optional: on a new epoch, push a gap (`NaN`) when the last point is more than 5 s old, and render with `connectNulls={false}`. Not required by any requirement. Planner's call.
   - Resolution: not drawn (plan 02-01 decisions block). Simulator prices restart from their seeds after a backend restart, PLAN.md §6 says the jump is expected, and no requirement asks for a gap marker. The P&L chart's history gaps (`GAP_MS`, plan 02-08) are a separate rule and are drawn.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Next build/dev, Vitest | ✓ | 22.15.0 | OK for next (>=20.9), vitest 5 (^22.12), vite 8 (>=22.12), eslint 10 (^22.13). **Not** OK for jsdom 31 → use jsdom 29.1.1. Upgrading to Node 26 LTS (matches the Docker stage) is optional |
| npm | Installs | ✓ | 10.9.2 | — |
| npm registry access | Installs | ✓ (sandbox needs `registry.npmjs.org` allowed) | — | — |
| npm cache `~/.npm/_cacache` | Installs | ✗ inside the sandbox (EPERM) | — | `npm_config_cache=$TMPDIR/npm-cache`, or run outside the sandbox |
| Local port binding | `next dev`, uvicorn, smoke checks | ✗ inside the sandbox | — | Sandbox approval per command, or `sandbox.network.allowLocalBinding: true` |
| uv + backend venv | Running the API in dev | ✓ | uv 0.12.15; venv Python 3.14 | — |
| Docker | Not needed this phase | ✓ | 29.9.3 | — |
| Backend API (Phase 1) | Everything | ✓ (complete; probed live) | FastAPI 0.168.1 | — |

**Missing dependencies with no fallback:** none.
**Missing dependencies with fallback:** jsdom 31 (use 29.1.1); sandboxed npm cache and port binding (env override or approval).

## Security Domain

### Applicable ASVS Categories (Level 1)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No login by design (PLAN); mitigated by the `127.0.0.1` publish (Phase 4) |
| V3 Session Management | no | No sessions or cookies |
| V4 Access Control | yes (indirect) | Backend D-01 Origin guard on every write. The frontend must call only same-origin relative URLs (`/api/...`), never an absolute cross-origin URL in production |
| V5 Input Validation | yes | Client regex + quantity checks for UX; the server's Pydantic `TradeRequest`/`WatchlistAddRequest` is authoritative |
| V6 Cryptography | no | — |
| V14 Configuration | yes | No secrets in the frontend bundle (no `NEXT_PUBLIC_*` keys). `FINALLY_API_ORIGIN` is dev-only and server-side in `next.config.ts` |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS via server strings (`detail`, tickers) | Tampering | React text rendering only; never `dangerouslySetInnerHTML`; `title` attributes set as props |
| Cross-site request from another page (CSRF-like) | Elevation of privilege | Backend Origin guard (D-01). Don't widen `FINALLY_ALLOWED_ORIGINS` beyond `http://localhost:3000` in dev, and never set it in Docker |
| Accidental trades from stray keys | Tampering (user intent) | No Enter-to-submit in the trade bar, no global hotkeys (Out of Scope list) |
| Connection-pool exhaustion from leaked `EventSource`s (HTTP/1.1, ~6 per origin) | Denial of service (self) | Ref-counted singleton closed on unmount; StrictMode-safe |
| Supply chain | Tampering | Exact pins + committed `package-lock.json`; `npm ci` in Docker (Phase 4); lucide pinned to 1.91.0 rather than a < 1-day-old release |

## Sources

### Primary (HIGH confidence)
- Repo code read this session: `backend/app/main.py`, `backend/app/market/stream.py`, `backend/app/market/models.py`, `backend/app/market/tickers.py`, `backend/app/api/{__init__,deps,errors,schemas,portfolio,watchlist,system}.py`, `backend/app/services/{portfolio,valuation,trading}.py` (excerpts), `backend/app/database/__init__.py` (excerpt), `backend/app/market/massive_source.py` (cadence lines)
- Live probes this session against the real backend (simulator, temp DB): health, SSE, watchlist, history (empty on a fresh DB), portfolio, trade (200/400/403/422), watchlist add/invalid, reset, unknown `/api` 404
- Throwaway Next 16.5.1 spike: dev rewrite proxy SSE timing with and without gzip and with `compress:false`; 500 through the proxy when the backend is down; `next build` with the conditional config → `out/`
- npm registry (`npm view`, `api.npmjs.org` downloads): versions, engines, peer dependencies, ages, repos, postinstall for every package listed
- Tarballs inspected: `create-next-app@16.5.1` (flags, Tailwind/Turbopack wiring, templates), `geist@1.10.0` (font variables), `eslint-config-next@16.5.1` + `eslint-plugin-react-hooks@7.1.1` (recommended rule set)
- Bundled Next docs `node_modules/next/dist/docs/` (16.5.1): static-exports (rewrites error under dev), `compress`, `agentRules`

### Secondary (MEDIUM confidence)
- Context7 `/websites/recharts_github_io`: Treemap props (`content`, `nodeGap` 3.9+, `isAnimationActive` "auto"), `responsive` prop, XAxis numeric domain
- Context7 `/vercel/next.js`: static export config and unsupported features
- Context7 `/pmndrs/zustand`: vanilla `createStore`, `useStore(store, selector)`, `useShallow`
- Context7 `/tailwindlabs/tailwindcss.com`: `@theme` keyframes, `motion-reduce`
- `.planning/research/{SUMMARY,STACK,ARCHITECTURE,PITFALLS}.md` (2026-12-14)

### Tertiary (LOW confidence)
- None relied on. The earlier LOW item (proxy buffering) is now verified.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Registry-verified today; engine conflicts resolved against the actual local Node.
- Architecture: HIGH for the data flow, contract and dev path (live-verified). MEDIUM for Recharts performance and treemap sizing (spike).
- Pitfalls: HIGH. Most were reproduced or read from source this session.

**Research date:** 2026-12-15
**Valid until:** 2027-01-14 (Next, lucide and vite release often; re-check pins if planning slips past this)
