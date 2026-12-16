# Stack Research

**Domain:** AI-powered simulated trading workstation (FastAPI + SQLite backend that already exists, plus a new Next.js static-export frontend, LLM chat, Docker packaging and E2E tests)
**Researched:** 2026-12-14
**Confidence:** HIGH for versions (read straight from the npm and PyPI registries, Docker Hub and nodejs.org today). MEDIUM for integration details that come from docs but haven't been run in this repo yet.

> Scope: only what the next milestone adds. The market-data stack (FastAPI 0.168.1, Starlette 1.10.0, uvicorn 0.57.0, httpx 0.29.0, pytest 9.2.0, ruff) is already locked in `backend/uv.lock` and isn't covered again here. See `.planning/codebase/STACK.md`.

## Recommended Stack

### Core Technologies

| Technology | Version (verified 2026-12-14) | Purpose | Why Recommended | Confidence |
|------------|-------------------------------|---------|-----------------|------------|
| Next.js (App Router) | **16.5.1** (released 2026-12-07) | Frontend framework, built with `output: 'export'` | Fixed by PLAN.md. Next 16 builds with Turbopack by default, and static export yields a plain `out/` folder that FastAPI can serve on one origin. Use only the App Router. With a single page you don't need dynamic routes, so none of the static-export limits apply. | HIGH |
| React / React DOM | **19.3.1** | UI runtime | Installed by Next 16. Every library below declares `^19` support in its peer dependencies. | HIGH |
| TypeScript | **^5.9 (5.9.3)**. Do **not** use 7.x yet | Type checking | `create-next-app@16.5.1` scaffolds `typescript: "^5"`. TS 7.0.2, the native Go compiler, is `latest` on npm, and `next build` can use it through the `tsc` CLI. But `eslint-config-next@16.5.1` and `typescript-eslint@8.76.0` both declare `typescript >=4.8.4 <6.1.0` as a peer, so `npm ci` fails with ERESOLVE under TS 7. TS 6.0.x installs too, but it changes defaults (for example `types`) that can break the Vitest globals typings. For a small app, keep the scaffold default. | HIGH |
| Tailwind CSS | **4.3.5** | Styling, dark theme tokens | Fixed by PLAN.md. v4 is configured in CSS, not JS: there is **no `tailwind.config.js`**. You write `@import "tailwindcss";` and define tokens in a `@theme { --color-…; --font-… }` block in `app/globals.css`. Autoprefixer and postcss-import are built in. | HIGH |
| `@tailwindcss/turbopack` | **4.3.5** | Tailwind integration for Turbopack | This is what `create-next-app@16.5.1 --tailwind` scaffolds by default. It adds a `turbopack.rules['*.css']` loader in `next.config.ts` and no `postcss.config.mjs`. Accept it. If it misbehaves, switch to `@tailwindcss/postcss@4.3.5` plus `postcss.config.mjs`, the long-proven path. The Turbopack loader has only been stable since 4.3.3 (July 2026). | MEDIUM |
| Recharts | **3.11.3** (2026-11-29) | Main price chart, P&L chart, positions treemap | Fixed by PLAN.md. Recharts 3 adds a `responsive` prop on charts (3.3+) that sizes the chart with normal CSS, so you can drop the `ResponsiveContainer` wrapper. `Treemap` takes a `content` renderer (receives `x, y, width, height, depth, name, index` and the data fields) for P&L-colored cells. | HIGH |
| LiteLLM | **1.113.4** (2026-12-13). Pin `litellm>=1.101.0,<2` | LLM gateway to OpenAI `gpt-6-luna` | Fixed by PLAN.md. LiteLLM treats GPT-6 names as the GPT-5 request family from v1.101.0 on, so `reasoning_effort` is passed through rather than dropped. Requires `openai>=2.20,<4` (resolves to 3.69.1) and `pydantic>=2.11`, both compatible with the existing lock. | HIGH |
| Pydantic | **2.14.4** (already locked as a transitive dependency) | Request/response models and the LLM structured-output schema | Add it as an explicit dependency now that app code imports it. The structured-output schema is a Pydantic model passed to LiteLLM as `response_format`. | HIGH |
| Node.js (Docker build stage and dev) | **26 LTS "Lithium", 26.15.0**. Image `node:26-slim` | Builds the static export | Node 26 entered LTS this autumn and the PLAN calls for it. Vitest 5 and jsdom 31 need Node ≥22.12 / ≥22.22.2, so use 26 in dev too: add `.nvmrc` (`26`) and `"engines": {"node": ">=22.12"}`. | HIGH |
| Python (runtime image) | **3.12**. Image `python:3.12-slim` (currently 3.12.16, Debian trixie) | Runs FastAPI | Fixed by PLAN.md. `requires-python = ">=3.12"` already. LiteLLM supports `>=3.10,<3.16`. | HIGH |
| uv | **0.13.15**. Image `ghcr.io/astral-sh/uv:0.13.15` | Installs Python dependencies from `uv.lock` in Docker | Fixed by PLAN.md. Copy the static binary from the official image; don't `pip install uv`. Pin the tag so builds are reproducible. | HIGH |

### Supporting Libraries — Frontend

| Library | Version | Purpose | When to Use | Confidence |
|---------|---------|---------|-------------|------------|
| `geist` | **1.10.0** | Geist Sans (UI text) and Geist Mono (prices, quantities, P&L) | Always. The npm package wraps `next/font/local`, so fonts are **bundled at build time with no network fetch**. `next/font/google` (the scaffold's default) downloads from Google during `next build`, which fails in offline or proxied Docker builds. Swap the scaffold's `next/font/google` import for `import { GeistSans } from 'geist/font/sans'` / `GeistMono from 'geist/font/mono'`. | MEDIUM |
| `lucide-react` | **1.91.0** | Icons (connection dot companions, buy/sell, reset, send, collapse chat, trend arrows) | Always. ESM with one export per icon, so tree-shaking keeps only what you import (roughly 1 KB per icon). Clean 1.5–2 px strokes fit a modern fintech look. | HIGH |
| `clsx` | **2.1.1** | Conditional class names (flash-up / flash-down, positive / negative) | Always. Tiny. | HIGH |
| `tailwind-merge` | **3.7.3** | Resolve conflicting Tailwind classes in shared components (`cn()` helper) | Use if you build reusable primitives (Panel, Button) that take a `className`. Skip it if components don't accept class overrides. | HIGH |
| `zustand` | **5.1.0** | Live price store: ring buffers (~600 points per ticker), latest price, connection status | Recommended. SSE delivers every ticker about twice a second. Selector subscriptions (`usePriceStore(s => s.prices[t])`) re-render only the row that changed, not the whole tree. About 1 KB. A hand-written `useSyncExternalStore` store is an acceptable alternative (see Alternatives). | MEDIUM |
| *(none)* `Intl.NumberFormat` / `Intl.DateTimeFormat` | built in | Currency, percent and time formatting | Always. Don't add `date-fns`, `dayjs`, `numeral` or `d3-format`. Create the formatters once at module scope and reuse them; constructing them per render is slow at 2 Hz. | HIGH |

### Supporting Libraries — Backend (add to `backend/pyproject.toml`)

| Library | Version | Purpose | When to Use | Confidence |
|---------|---------|---------|-------------|------------|
| `litellm` | `>=1.101.0,<2` (locks 1.113.4) | `litellm.acompletion(...)` to `openai/gpt-6-luna` | Chat endpoint. **Use the async `acompletion`**. A sync call would block the event loop that also runs the simulator and the SSE streams for up to 30 s. | HIGH |
| `pydantic` | `>=2.11` (locks 2.14.4) | Explicit dependency for the API and LLM schemas | Always. | HIGH |
| *(no new deps)* | — | Static files, SSE, SQLite | `starlette.staticfiles.StaticFiles` (already installed), the existing `StreamingResponse` SSE, and stdlib `sqlite3`. Don't add an ORM, `aiofiles`, `sse-starlette` or `python-dotenv` (Docker passes `--env-file`). | HIGH |
| `pytest-asyncio` (dev) | 1.5.0 (already `>=0.24`) | Async route and LLM tests | Already present. | HIGH |
| `respx` (dev, optional) | 0.23.1 | Mock httpx | Only if you test LiteLLM at the HTTP layer. Prefer injecting a fake completion function, or LiteLLM's `mock_response=` argument, at the `app/llm` boundary. | MEDIUM |

### Development Tools

| Tool | Version | Purpose | Notes | Confidence |
|------|---------|---------|-------|------------|
| Vitest | **5.1.2** | Frontend unit test runner | Officially documented by Next (`docs/app/guides/testing/vitest`). Needs Node `^22.12 \|\| ^24 \|\| >=26` and Vite 6–8. Config in `frontend/vitest.config.mts` with `plugins: [tsconfigPaths(), react()]` and `test: { environment: 'jsdom', setupFiles: ['./vitest.setup.ts'] }`. | HIGH |
| `@vitejs/plugin-react` | **6.3.1** | JSX transform for Vitest | Peer `vite ^8`, so install `vite@8` (8.4.3) explicitly so the peer resolves to the same copy. | HIGH |
| `vite-tsconfig-paths` | **6.1.1** | Resolve `@/*` imports in tests | As in the Next docs. | HIGH |
| `jsdom` | **31.3.0** | DOM for component tests | Needs Node ≥22.22.2. jsdom has **no `EventSource` and no `ResizeObserver`**: stub both in `vitest.setup.ts`. Recharts' `responsive` prop needs `ResizeObserver`. | HIGH |
| `@testing-library/react` | **16.3.3** | Component rendering | Also install `@testing-library/dom@10.4.2`, which is a peer since RTL 16. | HIGH |
| `@testing-library/jest-dom` | **8.0.0** | DOM matchers | v8 supports **only Vitest ≥5 <6**. Use `import '@testing-library/jest-dom/vitest'` in the setup file. | HIGH |
| `@testing-library/user-event` | **14.6.15** | Realistic typing and clicking (trade bar, chat input) | Prefer it over `fireEvent`. | HIGH |
| `@vitest/coverage-v8` | **5.1.2** | Coverage | Must match the Vitest version exactly (peer `vitest: 5.1.2`). | HIGH |
| `@playwright/test` | **1.66.0** | E2E in `test/` (its own `package.json`) | Runs from the host against the container at `http://127.0.0.1:8000`. Set `use.baseURL` and leave out `webServer` (the container is started by a script), or use `webServer: { command: 'docker run … -e LLM_MOCK=true …', url: 'http://127.0.0.1:8000/api/health' }`. Install only Chromium (`npx playwright install --with-deps chromium`) to keep CI fast. | HIGH |
| ESLint + `eslint-config-next` | **10.17.0** / **16.5.1** | Linting (flat config `eslint.config.mjs`, `core-web-vitals` + `typescript` presets) | Scaffolded by `create-next-app`. This is what pins TypeScript below 6.1. | HIGH |
| Prettier + `prettier-plugin-tailwindcss` | **3.10.3** / **0.8.1** | Formatting and class sorting | Optional but cheap. It keeps agent-written class strings consistent. | HIGH |
| Ruff | already locked | Python lint and format | Existing config. Keep it. | HIGH |

## Installation

```bash
# --- Frontend scaffold (from repo root) ---
npx create-next-app@16.5.1 frontend --ts --app --tailwind --eslint --no-src-dir \
  --import-alias "@/*" --use-npm
cd frontend

# Runtime deps
npm install recharts@^3.11.3 lucide-react@^1.91.0 clsx@^2.1.1 tailwind-merge@^3.7.3 \
  zustand@^5.1.0 geist@^1.10.0

# Test / tooling deps
npm install -D vitest@^5.1.2 @vitest/coverage-v8@5.1.2 vite@^8.4.3 @vitejs/plugin-react@^6.3.1 \
  vite-tsconfig-paths@^6.1.1 jsdom@^31.3.0 \
  @testing-library/react@^16.3.3 @testing-library/dom@^10.4.2 \
  @testing-library/jest-dom@^8.0.0 @testing-library/user-event@^14.6.15 \
  prettier@^3.10.3 prettier-plugin-tailwindcss@^0.8.1

# --- E2E (separate package, keeps Playwright out of the image) ---
cd ../test && npm init -y && npm install -D @playwright/test@1.66.0 && npx playwright install --with-deps chromium

# --- Backend additions ---
cd ../backend && uv add "litellm>=1.101.0,<2" "pydantic>=2.11"
```

### Key config snippets (verified against current docs)

```ts
// frontend/next.config.ts. Static export for prod; dev-only proxy to FastAPI.
import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'

const nextConfig: NextConfig = {
  ...(isDev
    ? { async rewrites() { return [{ source: '/api/:path*', destination: 'http://127.0.0.1:8000/api/:path*' }] } }
    : { output: 'export' }),
  images: { unoptimized: true },          // default image loader is unsupported in export
  // turbopack.rules for @tailwindcss/turbopack are added here by create-next-app
}
export default nextConfig
```
Rewrites are listed as unsupported with `output: 'export'`, so make them conditional. Keep them out of the exported config.

```css
/* frontend/app/globals.css: Tailwind v4 CSS-first theme */
@import "tailwindcss";

@theme {
  --color-bg: #0d1117;
  --color-panel: #161b22;
  --color-border: #30363d;
  --color-accent: #ecad0a;     /* accent yellow */
  --color-primary: #209dd7;    /* blue primary */
  --color-secondary: #753991;  /* purple submit */
  --color-up: #22c55e;
  --color-down: #ef4444;
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
}
```

```python
# backend/app/llm/client.py: the call shape PLAN.md requires
import litellm
from pydantic import BaseModel
from typing import Literal

class TradeIntent(BaseModel):
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float

class WatchlistIntent(BaseModel):
    ticker: str
    action: Literal["add", "remove"]

class LLMReply(BaseModel):          # every field required, no defaults (strict mode)
    message: str
    trades: list[TradeIntent]
    watchlist_changes: list[WatchlistIntent]

resp = await litellm.acompletion(
    model="openai/gpt-6-luna",
    messages=messages,
    response_format=LLMReply,       # LiteLLM converts it to a strict json_schema
    reasoning_effort="low",
    timeout=30,
    num_retries=0,                  # keep the 30 s budget honest; no hidden retries
)
reply = LLMReply.model_validate_json(resp.choices[0].message.content)
# litellm.Timeout -> 504; other litellm.APIError / ValidationError -> 502;
# missing OPENAI_API_KEY is checked before the call -> 503
```
Don't send `temperature`: GPT-6 accepts it only with `reasoning_effort="none"`, and LiteLLM drops or rejects it otherwise. Set `LITELLM_LOCAL_MODEL_COST_MAP=True` in the Dockerfile `ENV` so importing LiteLLM doesn't try to fetch a cost map from GitHub at startup (5 s timeout, then fallback).

```python
# backend/app/main.py: serve the export last, after all /api routers
from fastapi.staticfiles import StaticFiles
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
if STATIC_DIR.is_dir():   # absent in backend-only dev and in pytest
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
```
`html=True` serves `index.html` for `/` and Next's exported `404.html` for unknown paths, with a real 404 status. Mount it **after** `include_router(...)`: a root mount registered first would shadow `/api/*`.

```dockerfile
# Dockerfile (outline)
FROM node:26-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build                      # -> /frontend/out

FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_DEV=1 \
    LITELLM_LOCAL_MODEL_COST_MAP=True PYTHONUNBUFFERED=1
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=backend/uv.lock,target=uv.lock \
    --mount=type=bind,source=backend/pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-dev --no-install-project
COPY backend/ /app/
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev
COPY --from=frontend /frontend/out /app/static
RUN mkdir -p /app/db
EXPOSE 8000
CMD ["/app/.venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
```
Add a `.dockerignore` covering `frontend/node_modules`, `frontend/.next`, `frontend/out`, `backend/.venv`, `db/*.db`, `test/` and `.env`. Otherwise the build context balloons and the secret ends up in the image.

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| Vitest 5 + RTL | Jest 30.5.2 + `next/jest` + RTL | Only if the team already has Jest infrastructure. Jest needs SWC/Babel transform config and is slower. Vitest is in the Next docs, shares Vite's ESM resolution, and jest-dom 8 now targets Vitest first. |
| jsdom 31 | happy-dom 21.0.4 | If test speed becomes a problem. It's faster but less spec-complete. Recharts and RTL are tested most against jsdom. |
| `zustand` price store | Hand-written store + `useSyncExternalStore` (about 40 lines) | If you want zero extra dependencies. Same re-render isolation, but more code for agents to get right (subscription cleanup, snapshot identity). |
| Plain `fetch` wrapper (`lib/api.ts`) | TanStack Query 5.108.7 / SWR | Not worth it here: six endpoints, and PLAN.md defines refetch-after-mutation explicitly. A query cache adds stale-time logic that fights the "refetch portfolio after each trade/chat/reset" rule. |
| CSS transitions/keyframes via Tailwind for price flash and panel motion | `motion` 15.0.2 (formerly Framer Motion) | Only for something CSS can't do well, such as animated list reordering or a spring-animated chat drawer. If you add it, use `LazyMotion` + `m.*` to keep it to about 5 KB. PLAN.md specifies CSS transitions for flashes. |
| Recharts `Treemap` | `@nivo/treemap`, `d3-hierarchy` hand-rolled | Not applicable: PLAN.md fixes Recharts for the treemap. |
| Plain SVG `<path>` sparklines | Recharts `<LineChart>` per row | Never for sparklines. PLAN.md requires plain SVG, and ten-plus Recharts instances re-rendering at 2 Hz is wasteful. |
| `geist` (local fonts) | Inter via `@fontsource-variable/inter` 5.3.2 + JetBrains Mono 5.3.1 | If you want a more neutral, Robinhood-like look. Also bundled locally with no build-time network. Either is fine; just don't use `next/font/google` in Docker. |
| ESLint (scaffold default) | Biome 2.6.11 (`create-next-app --biome`) | For a single fast formatter and linter. You lose `eslint-config-next` rules (core-web-vitals, react-hooks), which catch real bugs in agent-written hooks. |
| Dev proxy via Next `rewrites` | Build once and let FastAPI serve `frontend/out` (`npm run build && uv run uvicorn …`) | Use it if SSE through the Next dev proxy shows buffering (events arrive in bursts). It's also the most faithful pre-Docker check. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| TypeScript 7.x (`typescript@latest`) | `typescript-eslint` 8.76 and `eslint-config-next` 16.5.1 require `<6.1.0`, so `npm ci` fails. TS 7 has no JS compiler API for lint tooling yet. | `typescript@^5` as scaffolded |
| `tailwind.config.js` / `@tailwind base;` directives | v3 idioms. v4 ignores the JS config unless you add `@config`, which defeats the CSS-first model and confuses agents. | `@import "tailwindcss"` + `@theme` in `globals.css` |
| `autoprefixer`, `postcss-import` | Built into Tailwind v4. Adding them duplicates work. | Nothing |
| `ResponsiveContainer` (Recharts) | Legacy wrapper with custom size resolution that often renders at 0 height in flex layouts. | The `responsive` prop on `LineChart` / `AreaChart` / `Treemap` + CSS height |
| Recharts animations on live charts | Default `isAnimationActive` re-animates the whole line on every SSE tick, which looks jittery and burns CPU. | `isAnimationActive={false}` on `Line`/`Area` fed by the ring buffer. Keep animation only on the treemap and the initial P&L load. |
| `next/font/google` in the Docker build | Fetches from fonts.googleapis.com during `npm run build`, so builds fail offline or behind a corporate proxy. | `geist` package or `@fontsource-variable/*` |
| `next/image` with the default loader | Unsupported in static export, and the build errors. | `<img>` or `images: { unoptimized: true }` (there are hardly any images anyway) |
| Server Actions, Route Handlers, `cookies()`, middleware/`proxy.ts` | Not supported in `output: 'export'`. All server logic lives in FastAPI. | `fetch('/api/…')` from client components |
| `litellm.completion` (sync) inside `async def` routes | Blocks the event loop, freezing the simulator tick and every SSE stream for the duration of the LLM call (up to 30 s). | `await litellm.acompletion(...)` |
| `temperature=` with `gpt-6-luna` | Only valid with `reasoning_effort="none"`. PLAN requires `"low"`, so LiteLLM drops or rejects it. | Omit it |
| LiteLLM Proxy / Router | Gateway server and multi-deployment routing are pointless for one model in one process. | The `litellm` SDK directly |
| Raw `openai` SDK | PLAN.md mandates LiteLLM. | `litellm.acompletion` |
| Chat streaming (`stream=True`) | Out of scope per PLAN.md, and it complicates structured-output parsing. | One complete response + loading indicator |
| `uvicorn --workers N` / gunicorn | The price cache is in process memory. Multiple workers mean divergent prices and duplicate simulators. | `--workers 1` |
| `pip install uv` in the image | Slower, unpinned, and pulls pip into the runtime. | `COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /uvx /bin/` |
| Full `node`/`python` images, or Alpine | Full images are 3–5x larger. Alpine (musl) breaks prebuilt wheels for `tokenizers`/`tiktoken` (LiteLLM dependencies) and forces source builds. | `node:26-slim`, `python:3.12-slim` |
| WebSockets / socket.io | PLAN.md picks SSE. | Native `EventSource` |
| Moment.js, Lodash, UI kits (MUI, Chakra, Ant) | Bundle bloat. UI kits fight a custom terminal aesthetic and Tailwind v4 tokens. | `Intl.*`, small local helpers, Tailwind components |
| `shadcn/ui` wholesale | Pulls in Radix, `class-variance-authority` and `tw-animate-css` for maybe two components (dialog, tooltip). | A hand-built confirm dialog for reset (native `<dialog>` element) and CSS tooltips. If you want shadcn, add only individual primitives. |

## Stack Patterns by Variant

**Price flash (green/red, ~500 ms fade). CSS only, no animation library:**
- Keep `lastPrice` per ticker in a `useRef`. When the new price differs, set `data-flash="up"|"down"`, then clear it after 500 ms (or restart a keyframe with `key={tick}`). Define the keyframes in `globals.css` with `@keyframes flash-up { from { background-color: rgb(34 197 94 / .35) } to { background-color: transparent } }` and expose them through `@theme { --animate-flash-up: flash-up 500ms ease-out; }` so `animate-flash-up` works as a Tailwind utility.
- Use `font-mono tabular-nums` on every number so digits don't shift width as prices tick. This matters more for the fintech feel than any library.

**Modern fintech look (PROJECT.md: Robinhood/TradingView feel, PLAN.md colors):**
- Use Geist Sans for UI text and Geist Mono with `tabular-nums` for numbers. Pair `rounded-xl` panels with 1 px `border-white/5` borders on `#0d1117`, and a subtle accent glow (`shadow-[0_0_24px_-6px_var(--color-primary)]`) only on focus and active states.
- Lucide icons at 16 px with stroke width 1.75.
- Keep motion to CSS `transition-colors` / `transition-[width,opacity]` and the flash keyframes. Respect `prefers-reduced-motion` with Tailwind's `motion-safe:` variant.

**Time-scale P&L chart (points unevenly spaced):**
- Convert `recorded_at` to epoch ms. Use `<XAxis dataKey="t" type="number" scale="time" domain={['dataMin','dataMax']} tickFormatter={fmtTime} />`. A category axis would space points evenly and distort gaps where the app wasn't running, which violates PLAN.md §10.
- Append the live total as the final point `{t: Date.now(), v: liveTotal}`.

**Treemap colored by P&L:**
- `data={positions.map(p => ({ name: p.ticker, size: p.marketValue, pnlPct }))}`, `dataKey="size"`, and a `content` renderer that maps `pnlPct` to a diverging red–neutral–green scale (clamp at ±5%). Hide labels when the cell is under about 40×20 px. With no positions, render an empty state instead of the chart.

**Dev loop without Docker:**
- Terminal A: `cd backend && uv run uvicorn app.main:app --port 8000 --workers 1`. Terminal B: `cd frontend && npm run dev` (port 3000, proxying `/api` through dev-only rewrites).
- If SSE through the Next proxy arrives in bursts, set `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no` on the SSE response (harmless in production too). Failing that, run `npm run build` and browse FastAPI at :8000 directly.

**E2E isolation:**
- Run the container with **no volume** and `-e LLM_MOCK=true`, published on `127.0.0.1:8000`. For the SSE-resilience scenario, try `context.setOffline(true)` and assert the status dot turns yellow/red, then back to green. If Chromium keeps the existing EventSource open, use `docker restart` from a test fixture instead.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| next@16.5.1 | react@^19, node >=20.9 | Turbopack is the default for dev and build. |
| eslint-config-next@16.5.1, typescript-eslint@8.76.0 | typescript >=4.8.4 **<6.1.0** | The reason not to use TS 7. |
| vitest@5.1.2 | vite ^6.4 / ^7 / ^8, node ^22.12 / ^24 / >=26 | |
| @vitejs/plugin-react@6.3.1 | vite **^8** | Install vite@8 explicitly. |
| @testing-library/jest-dom@8.0.0 | vitest **>=5 <6**, node >=22 | Stay on jest-dom 7 if ever pinned to Vitest 4. |
| @vitest/coverage-v8@5.1.2 | vitest **5.1.2** exactly | Bump them together. |
| jsdom@31.3.0 | node ^22.22.2 / ^24.15 / >=26 | Older Node 22 patch releases fail. |
| recharts@3.11.3 | react ^16.8–^19 | `responsive` prop needs ≥3.3. |
| tailwindcss@4.3.5 | @tailwindcss/turbopack@4.3.5 or @tailwindcss/postcss@4.3.5 | Keep all `@tailwindcss/*` at the same version as `tailwindcss`. |
| @playwright/test@1.66.0 | node >=20 | Browsers are tied to the package version. Re-run `playwright install` after bumps. |
| litellm@1.113.4 | openai >=2.20,<4 (3.69.1); pydantic >=2.11; httpx >=0.28,<1; python >=3.10,<3.16 | Fits the existing lock (httpx 0.29, pydantic 2.14.4, Python 3.12). Pulls `tokenizers` and `tiktoken` wheels, so image size grows by tens of MB; that's acceptable. |
| fastapi@0.168.1 / starlette@1.10.0 | `StaticFiles(html=True)` | Serves `index.html` for directories and `404.html` with status 404. |
| node:26-slim / python:3.12-slim | Debian trixie base | Both glibc, so prebuilt wheels work. |

## Sources

- npm registry (`registry.npmjs.org/<pkg>/latest`, queried 2026-12-14): versions, engines and peer dependencies for next, react, typescript (dist-tags show 7.0.2 latest, 6.0.3, 5.9.3), tailwindcss, @tailwindcss/turbopack (first stable 4.3.3 on 2026-07-31), recharts, vitest, vite, @vitejs/plugin-react, @testing-library/*, jsdom, happy-dom, @playwright/test, lucide-react, motion, geist, zustand, eslint, eslint-config-next, typescript-eslint, prettier. HIGH
- `create-next-app@16.5.1` tarball (inspected): scaffolds `typescript: "^5"`, Turbopack by default, `@tailwindcss/turbopack` loader with no postcss config, ESLint 10 flat config, Geist via `next/font/google`. HIGH
- PyPI JSON API (queried 2026-12-14): litellm 1.113.4 (requires openai<4,>=2.20; pydantic>=2.11), openai 3.69.1, fastapi 0.168.1, pydantic 2.14.4, uvicorn 0.57.0, uv 0.13.15, respx 0.23.1. HIGH
- nodejs.org/dist/index.json: v26.15.0 is LTS "Lithium" (2026-12-07). Docker Hub tags: `node:26-slim`, `python:3.12-slim` (3.12.16, trixie). HIGH
- Context7 `/vercel/next.js`: static export unsupported features (rewrites, route handlers with Request, default image loader, Server Actions), `output: 'export'` produces `out/`, Vitest setup guide. MEDIUM (Context7, consistent with the scaffold)
- [Next.js TypeScript docs](https://nextjs.org/docs/app/api-reference/config/typescript): TS 7 has no JS compiler API, and `next build` uses the project-local `tsc` CLI by default. HIGH
- [LiteLLM GPT-6 notes](https://docs.litellm.ai/blog/gpt_6_sol_luna): `openai/gpt-6-luna`, GPT-5 family handling from v1.101.0, `reasoning_effort` none..max (default medium), `temperature` only with effort `none`. HIGH
- Context7 `/websites/litellm_ai`: `response_format` accepts a Pydantic model or strict json_schema; exception mapping (`Timeout` = 408 / `openai.APITimeoutError`, `AuthenticationError`, `RateLimitError`, `APIConnectionError`); `num_retries` vs `max_retries`; `LITELLM_LOCAL_MODEL_COST_MAP`. MEDIUM
- Context7 `/websites/recharts_github_io`: `responsive` prop (3.3+), Treemap `content` / `TreemapNode`, `nodeGap`/`nodeInset`, XAxis `type="number"`, `domain`, `scale`. MEDIUM
- Context7 `/tailwindlabs/tailwindcss.com`: v4 CSS-first `@theme`, `@tailwindcss/postcss`, no autoprefixer, `@custom-variant dark`. MEDIUM
- Context7 `/kludex/starlette`: `StaticFiles(html=True)` source, with index.html and 404.html behaviour. HIGH (source code)
- Context7 `/astral-sh/uv`: Docker integration guide (`--no-install-project`, cache mount, `UV_LINK_MODE=copy`, `--locked`). MEDIUM
- Context7 `/microsoft/playwright`: `webServer`, `baseURL` config. MEDIUM
- [@testing-library/jest-dom README](https://www.npmjs.com/package/@testing-library/jest-dom) (registry readme): v8 supports Vitest ≥5 only; `@testing-library/jest-dom/vitest` import. HIGH
- Web search, Next.js SSE buffering through proxies ([vercel/next.js#48427](https://github.com/vercel/next.js/discussions/48427), [Medium: fixing slow SSE in Next.js](https://medium.com/@oyetoketoby80/fixing-slow-sse-server-sent-events-streaming-in-next-js-and-vercel-99f42fbdb996)): compression and proxy buffering are the usual cause, and `no-transform` / `X-Accel-Buffering: no` help. LOW (not reproduced for the `next dev` rewrite path; verify with `curl -N`)
- Web search, TS 7 vs typescript-eslint ([achromatic.dev](https://www.achromatic.dev/blog/nextjs-16-3-typescript-7-upgrade), [DEV: why your TS 7 upgrade broke ESLint](https://dev.to/dev_encyclopedia/why-your-typescript-7-upgrade-broke-eslint-ts-jest-and-ts-morph-385k)): corroborates the peer-range conflict seen in the registry. MEDIUM

---
*Stack research for: AI trading workstation (FinAlly), milestone: everything beyond market data*
*Researched: 2026-12-14*
