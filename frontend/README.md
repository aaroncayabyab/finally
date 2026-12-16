# FinAlly frontend

The trading workstation UI: a Next.js + TypeScript app built as a **static export**
(`output: "export"`) and served by FastAPI on the same origin as the API (PLAN.md §3).
In production there is no Node server: `npm run build` writes plain files to `frontend/out/`,
and the backend serves them at `/`, next to `/api/*` and the `/api/stream/prices` SSE stream.

The app talks to the backend only through same-origin `/api/*` requests and one
`EventSource` on `/api/stream/prices`. It knows nothing about Python.

## Scripts

Run them from the repo root with `npm --prefix frontend run <script>`, or from `frontend/`
with `npm run <script>`. Install dependencies first with `npm --prefix frontend ci`.

| Script      | What it does                                                          |
|-------------|-----------------------------------------------------------------------|
| `dev`       | `next dev --hostname 127.0.0.1`: hot reload on http://127.0.0.1:3000  |
| `build`     | `next build`: the static export in `frontend/out/`                    |
| `test`      | `vitest run`: unit and component tests (jsdom)                        |
| `lint`      | `eslint`                                                              |
| `typecheck` | `tsc --noEmit`                                                        |

## Dev loop (two terminals)

Terminal 1, the backend on loopback only:

```bash
cd backend && FINALLY_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

Terminal 2, the Next dev server (from the repo root):

```bash
npm --prefix frontend run dev
```

Open http://127.0.0.1:3000. Edits hot-reload, and prices stream live from the backend.

In dev, `next dev` proxies `/api/*` to the backend (`rewrites` in `next.config.ts`), so the
browser still sees a single origin and no CORS setup is needed. The proxy target defaults to
`http://127.0.0.1:8000`; set `FINALLY_API_ORIGIN` before `npm run dev` to point it elsewhere.
That variable is read only by the dev proxy and is never compiled into the bundle.

Three settings make this loop work. All apply to development only.

### Why `compress: false`

Next's dev server gzips proxied responses when the browser sends `Accept-Encoding: gzip`,
which browsers always do. Gzip buffers the endless `text/event-stream`, so prices would arrive
in large bursts or not at all while the connection dot still shows live. The dev branch of
`next.config.ts` sets `compress: false` so events arrive about every 500 ms. If prices stall in
dev, check DevTools: `/api/stream/prices` must not carry `Content-Encoding: gzip`.

### Why `proxyTimeout`

The dev proxy gives up on a request after 30 s by default and answers with a non-JSON error.
A chat request waits on the LLM, and the backend's own LLM timeout is also 30 s, so a slow reply
was cut by the proxy just before the backend could answer with its 504 ("The AI assistant took
too long to respond…"). The UI then showed the generic network error instead. The dev branch of
`next.config.ts` sets `experimental.proxyTimeout` to 60 s, so the backend's 504 reaches the UI;
the chat client still gives up on its own at 45 s. Production is unaffected: the static export
is served by FastAPI on the same origin, with no proxy in between.

### Why `FINALLY_ALLOWED_ORIGINS`

The backend rejects state-changing requests (trade, watchlist add and remove, reset) whose
`Origin` names another site, with `403 Cross-origin request rejected`. The app has no login, so
this guard is what stops any other web page in your browser from trading on your account
(`backend/app/api/deps.py`). Behind the dev proxy the browser's Origin is
`http://127.0.0.1:3000` (or `http://localhost:3000`) while the request reaches FastAPI on
port 8000, so without the variable every write fails in dev while reads still work.

Rules for this variable:

- Set it to exactly the two loopback dev origins shown above, `http://localhost:3000` and
  `http://127.0.0.1:3000`, and nothing else. Entries must match exactly.
- Keep the dev backend bound to `--host 127.0.0.1`, so nothing beyond your machine can reach it.
- **Never set `FINALLY_ALLOWED_ORIGINS` in Docker**, in `.env`, or anywhere outside this dev
  loop. In the container the page and the API share one origin, so the guard needs no
  exceptions, and any entry there only weakens it.
- Never add CORS middleware to the backend instead.

## Production-faithful check

This runs the frontend exactly as the Docker image does: static files served by FastAPI.

```bash
npm --prefix frontend run build
```

Then restart the backend (stop terminal 1 and run its command again; the allowed-origins
variable is not needed for this check). The backend looks for `frontend/out/index.html`
**once, at startup**, so a build made while it runs is served only after a restart. Open
http://127.0.0.1:8000: the same page, now served by FastAPI, with prices streaming. Every
response there carries `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors
'none'`, so no other site can frame the app.

`FINALLY_STATIC_DIR` overrides the build directory the backend serves. Without a build the
backend serves the API only.

## Notes for sandboxed agents

- npm cannot write to `~/.npm` inside the agent sandbox. Point the cache at a temporary
  directory: `npm --prefix frontend ci --cache "$TMPDIR/npm-cache"` (or export
  `npm_config_cache=$TMPDIR/npm-cache`).
- Binding a local port (`next dev`, `uvicorn`, and `next build`, which also binds one) needs
  sandbox approval, or `sandbox.network.allowLocalBinding: true`. Unit tests, lint and
  typecheck need neither.
