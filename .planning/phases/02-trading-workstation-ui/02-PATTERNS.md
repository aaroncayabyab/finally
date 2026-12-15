# Phase 2: Trading Workstation UI - Pattern Map

**Mapped:** 2026-12-15
**Files analyzed:** ~45 new frontend files (grouped below), 0 backend files modified
**Analogs found:** 0 in-repo frontend analogs (greenfield: `frontend/` does not exist). 9 tracked backend files act as the **contract sources** the frontend must mirror.

All paths below are git-tracked (`git ls-files backend/app` verified). No mirror paths.

## File Classification

| New File | Role | Data Flow | Contract source / analog | Match Quality |
|---|---|---|---|---|
| `frontend/next.config.ts` | config | request-response (dev proxy) | `backend/app/main.py` `resolve_static_dir` (L37-45), `create_app` (L94-115); `backend/app/api/deps.py` `FINALLY_ALLOWED_ORIGINS` (L18-20) | contract |
| `frontend/vitest.config.mts`, `vitest.setup.ts` | config/test | - | none; RESEARCH "Vitest config and setup" (L540) | none |
| `frontend/app/layout.tsx`, `page.tsx` | component (root) | - | none; RESEARCH structure (L224-247), Pitfall 8 | none |
| `frontend/app/globals.css` | config (theme) | - | none; RESEARCH "Theme tokens" (L557) + UI-SPEC tokens | none |
| `frontend/lib/api/types.ts` | model | - | `market/models.py` L37-46, `services/valuation.py` L37-84, `services/trading.py` L39-48, `services/portfolio.py` L221, L274-289 | contract (exact) |
| `frontend/lib/api/client.ts` | utility | request-response | `backend/app/api/errors.py` (whole file) | contract |
| `frontend/lib/api/endpoints.ts` | service | request-response (CRUD) | `api/portfolio.py`, `api/watchlist.py` | contract |
| `frontend/lib/market/marketStore.ts` | store | streaming | `market/stream.py`, `market/models.py` | contract; RESEARCH Pattern 1 (L249-284) |
| `frontend/lib/market/priceStream.ts` | service | streaming / event-driven | `market/stream.py` L43-80 | contract; RESEARCH Pattern 2 (L287) |
| `frontend/lib/market/ringBuffer.ts` | utility | transform | none | none |
| `frontend/lib/account/accountStore.ts`, `actions.ts` | store/service | CRUD (mutate -> refetch) | `api/portfolio.py`, `api/watchlist.py` | contract; RESEARCH Pattern 6 (L364) |
| `frontend/lib/portfolio/derive.ts` | utility | transform | `backend/app/services/valuation.py` L47-114 | exact (port) |
| `frontend/lib/tickers.ts` | utility | transform | `backend/app/market/tickers.py` L6-20 | exact (port) |
| `frontend/lib/format.ts`, `heat.ts`, `cn.ts` | utility | transform | none; RESEARCH "Formatters" (L523), Pitfall 7 | none |
| `frontend/lib/ui/selectionStore.ts`, `toastStore.ts` | store | event-driven | none; same Zustand vanilla style as Pattern 1 | none |
| `frontend/components/*` (Panel, Button, IconButton, Input, FlashPrice, ChangeChip, Sparkline, Skeleton, PanelState, StatusDot, Toaster/Toast, Dialog) | component | - | none; UI-SPEC + RESEARCH Pattern 3 (FlashPrice, L311) | none |
| `frontend/features/{header,watchlist,chart,trade,heatmap,pnl,positions,reset}/*` | component | event-driven / CRUD | none; UI-SPEC per panel; Pattern 5 (treemap, L357) | none |
| `frontend/features/Workstation.tsx` | component (shell) | - | none; must include `<aside data-slot="chat" data-testid="chat-slot"/>` | none |
| `frontend/hooks/useLivePortfolio.ts` | hook | transform | `services/valuation.py` `value_portfolio` | contract |
| `frontend/hooks/useThrottled.ts`, `usePrefersReducedMotion.ts` | hook | - | none | none |
| `frontend/**/*.test.ts(x)` | test | - | backend tests are pytest only (`backend/tests/services/test_valuation.py`, `backend/tests/market/test_models_cache_tickers.py`) — reuse their **cases**, not structure | partial |

## Pattern Assignments (contract sources)

### `frontend/lib/api/types.ts` (model)

**SSE row** — `backend/app/market/models.py` L37-46 (prices rounded to 2dp; timestamp `...T15:30:00.500Z`, L49-55):
```python
"ticker": self.ticker, "price": round(self.price, 2), "previous_price": round(self.previous_price, 2),
"reference_price": round(self.reference_price, 2), "direction": self.direction,
"timestamp": format_timestamp(self.timestamp),
```
Event envelope: `{"prices": [...]}`, sorted by ticker (`market/stream.py` L27-30).

**Portfolio** — `backend/app/services/valuation.py` L37-44, L62-70: `cash_balance: number`, `total_value: number|null`, `unrealized_pnl: number|null`, positions `{ticker, quantity, avg_cost, current_price|null, market_value|null, unrealized_pnl|null, unrealized_pnl_percent|null}`. Note: totals become null if **any** position is unpriced (L104-105).

**Trade result** — `backend/app/services/trading.py` L41-48: `{ticker, side, quantity, price, executed_at, cash_balance}`.

**Watchlist entry** — `backend/app/services/portfolio.py` L274-289: `{ticker, price|null, previous_price|null, reference_price|null}`; GET wraps in `{tickers: [...]}`.

**History** — `services/portfolio.py` L221 + `api/portfolio.py` L40-45: `{snapshots: [{total_value, recorded_at}]}`.

### `frontend/lib/api/client.ts` (utility, request-response)

Source: `backend/app/api/errors.py`. Every error body is `{"detail": string}` (L42-43). Status map: 422 validation (L49-51, message is `"field: msg; field: msg"`, L25-39), 400 `TradeRejected` (L62-64), 404 `NotOnWatchlist` (L66-68), 403 cross-origin (deps.py L62), 500 `"Internal server error"` (L70-73). `ApiError` should carry `status` + `detail` string; fall back to a generic message if body isn't JSON. DELETE returns 204 with no body (`api/watchlist.py` L36-48) — do not `res.json()` it. Follow RESEARCH "API client (as-built error contract)" L500.

### `frontend/lib/api/endpoints.ts` (service, CRUD)

Routes (`api/portfolio.py` L12-45, `api/watchlist.py` L17-48):
```
GET  /api/portfolio            POST /api/portfolio/trade {ticker, side, quantity}
POST /api/portfolio/reset      GET  /api/portfolio/history
GET  /api/watchlist            POST /api/watchlist {ticker}   DELETE /api/watchlist/{ticker} -> 204
```
`quantity` must be a JSON **number**: `TradeRequest.quantity` is `strict=True`, `extra="forbid"`, `gt=0`, `le=1_000_000_000`, max 4 decimals (`api/schemas.py` L18-33; RESEARCH Pitfall 4). POST watchlist of an existing ticker is a no-op 200 (L32) — RESEARCH Pitfall 11.

**Same-origin guard** (`api/deps.py` L45-62): POST/DELETE with a foreign `Origin` get 403. In dev, `next dev` on another port must either proxy via `next.config.ts` rewrites or set `FINALLY_ALLOWED_ORIGINS` (L18-20) — RESEARCH Pitfall 3.

### `frontend/lib/market/priceStream.ts` + `marketStore.ts` (streaming)

Source `backend/app/market/stream.py` L43-80: first frame is `retry: 2000` (L59), then full state immediately on connect and one event per cache version; idle `: keep-alive` comments every 15s (L17-20, L67-69) which EventSource ignores. Because every event is full state, reconnect needs no special handling, but suppress flash on the first event after (re)connect (RESEARCH Pitfall 5). Flash on change of the **displayed rounded price**, not on `direction` alone (`models.py` L19-23 docstring). Store code: copy RESEARCH Pattern 1 (L249-279) verbatim; status machine: Pattern 2 (L287-310). Dev: SSE through Next proxy stalls — Pitfall 2 / `next.config.ts` example L472-496.

### `frontend/lib/portfolio/derive.ts` (pure transform, port)

Source `backend/app/services/valuation.py` L56-114. Mirror exactly:
- `market_value = round2(qty * price)`; `pnl = market_value - round2(qty * avg_cost)` (L74-76)
- `pnl_percent = round2((price - avg_cost) / avg_cost * 100)`, null when avg_cost is 0 (L77)
- unpriced position -> its 4 price fields null, and portfolio `total_value`/`unrealized_pnl` null (L71-72, L104-105)
- no positions -> total = cash (L97-98); positions sorted by ticker (L101)
- use the SSE cent-rounded price as input (module docstring L5-7). Half-up rounding (`ROUND_HALF_UP`). Port test cases from `backend/tests/services/test_valuation.py`.

### `frontend/lib/tickers.ts` (port)

Source `backend/app/market/tickers.py` L6-20:
```python
_TICKER_RE = re.compile(r"[A-Z]{1,5}(\.[A-Z]{1,2})?")
ticker = raw.strip().upper(); if not _TICKER_RE.fullmatch(ticker): raise ...
```
TS: `/^[A-Z]{1,5}(\.[A-Z]{1,2})?$/` after `trim().toUpperCase()`. Must not be stricter than server (RESEARCH Pitfall 10).

### `frontend/next.config.ts` (config)

Build must emit `frontend/out/index.html`: backend serves it only if `frontend/out` (or `backend/static`, or `FINALLY_STATIC_DIR`) contains `index.html` at startup (`main.py` L37-45, L107-113). Unknown `/api/*` already returns JSON 404 before the frontend mount (L104). Copy RESEARCH code example L472-496.

## Shared Patterns

- **Error display:** all API failures surface `ApiError.detail` (single string, from `api/errors.py`) in toasts/inline — apply to trade bar, watchlist add/remove, reset.
- **Mutate -> refetch:** after trade/watchlist/reset, refetch `GET /api/portfolio` (+ watchlist/history) per PLAN.md §10; reset returns the portfolio shape directly (`api/portfolio.py` L32-37). RESEARCH Pattern 6.
- **Null propagation:** any price-derived value may be null (watchlist entry, positions, totals); render a placeholder, never 0.
- **Zustand vanilla stores + primitive selectors:** Pattern 1 rules (L251-255) apply to marketStore, accountStore, selectionStore, toastStore.
- **Code conventions:** backend file-header style (path comment + docstring, PLAN.md § cross-refs) has a TS equivalent: header comment naming the file and the backend contract it mirrors.

## No Analog Found

All UI components, features, hooks, ring buffer, formatters, theme and Vitest setup — no frontend exists in the repo. Planner should use UI-SPEC (`02-UI-SPEC.md`) and RESEARCH.md Patterns 1-6, Code Examples (L470-578), and Pitfalls 1-13.

## Metadata

**Analog search scope:** `backend/app/**` (all tracked), `backend/tests/**` listing; `frontend/` absent.
**Files scanned:** 12
**Pattern extraction date:** 2026-12-15
