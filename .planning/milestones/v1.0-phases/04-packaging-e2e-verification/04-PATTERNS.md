# Phase 4: Packaging & E2E Verification - Pattern Map

**Mapped:** 2026-12-16
**Files analyzed:** 22 (new + modified)
**Analogs found:** 12 / 22 (the rest are new kinds of files: Dockerfile, scripts, compose, Playwright; use RESEARCH.md Code Examples)

Source tree is the authority (`.claude/CLAUDE.md` "Implementation Status" is stale: frontend and chat exist). All analog paths below verified with `git ls-files`. `Dockerfile`, `.dockerignore`, `.gitattributes`, `docker-compose.yml`, `scripts/`, `test/` are NOT tracked today (all new).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `backend/app/main.py` (modify: signal chaining + `app.state.shutting_down`) | config / composition root | event-driven (signals) | itself, `lifespan` lines 68-96 | exact (in-place) |
| `backend/app/market/stream.py` (modify: stop on flag) | route | streaming | itself, lines 62, 73-80 | exact (in-place) |
| `backend/tests/test_shutdown.py` (new) | test | event-driven | `backend/tests/test_app.py` + `backend/tests/market/test_stream.py` | exact |
| `Dockerfile` | config | batch (build) | none tracked (git history `e44eb92` only) | none -> RESEARCH |
| `.dockerignore` | config | - | `.gitignore` (lines 138-145, 210-219) | partial |
| `.gitattributes` | config | - | none | none |
| `docker-compose.yml` | config | - | none | none -> RESEARCH |
| `scripts/start_mac.sh`, `scripts/stop_mac.sh` | utility (host script) | request-response (docker CLI) | none tracked (`git show e44eb92:scripts/start_mac.sh`) | none -> RESEARCH |
| `scripts/start_windows.ps1`, `scripts/stop_windows.ps1` | utility | same | none | none -> RESEARCH Pattern 5 |
| `.env.example` (maybe modify: header "no quotes, no inline comments") | config | - | itself | exact |
| `.gitignore` (modify: `test/node_modules`, `test-results/`, `playwright-report/`) | config | - | itself line 213 `node_modules/` already global | exact |
| `test/package.json`, `test/tsconfig.json` | config | - | `frontend/package.json` (scripts block), frontend tsconfig | role-match |
| `test/playwright.config.ts` | config | - | `frontend/vitest.config.mts` (test-runner config style) | partial |
| `test/global-setup.ts`, `test/global-teardown.ts` | test harness | batch (docker CLI) | none | none -> RESEARCH Pattern 7 |
| `test/support/ids.ts` | utility | - | testids in `frontend/features/**` (see Selector map) | role-match |
| `test/support/money.ts` | utility | transform | `frontend/lib/format.ts` (line 10 MINUS, 14-19 usd) | exact |
| `test/support/docker.ts`, `test/support/app.ts` | utility | request-response | none | none |
| `test/e2e/*.spec.ts` (fresh, watchlist, trade, portfolio-viz, chat, reset, sse) | test (E2E) | request-response / streaming | frontend RTL tests (`frontend/features/chat/ChatPanel.test.tsx`) for selector usage | partial |
| `test/nokey/*.spec.ts` | test (E2E) | request-response | `frontend/features/chat/ChatPanel.test.tsx:236` (UNAVAILABLE_BODY) | partial |
| `test/packaging/*.spec.ts` | test | batch | none | none |
| `test/README.md` | docs | - | - | - |
| `.planning/phases/04-*/COVERAGE.md` (TEST-01/02 audit) | docs | - | `.planning/phases/01-backend-trading-api/COVERAGE.md` | exact |

## Pattern Assignments

### `backend/app/main.py` (composition root, event-driven) - modify

**Analog:** itself. Imports (lines 10-29) are stdlib / third-party / `app` groups (ruff `I`); add `signal`, `threading`, `from collections.abc import Callable` to the stdlib group.

**Lifespan to extend** (lines 68-96):
```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()  # PLAN.md §7: before any background task starts
    cache = PriceCache()
    source = create_market_data_source(cache)
    await source.start(await asyncio.to_thread(priced_tickers))
    app.state.price_cache = cache
    ...
    app.state.background_tasks = tasks
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)  # stopped before the source
        await source.stop()
```
Insert `app.state.shutting_down = threading.Event()` and `restore_signals = chain_shutdown_signals(app.state.shutting_down)` before `try:`; call `restore_signals()` first in `finally:`. Put `chain_shutdown_signals` as a module-level function with a `# --- shutdown signal ---` divider (RESEARCH "Shutdown flag" code). Module-level tunables pattern (lines ~31-36: constants read at lifespan start so tests monkeypatch them) applies if a timeout constant is added. Keep the docstring run command (line 4) and update it to mention `--timeout-graceful-shutdown 5`.

### `backend/app/market/stream.py` (route, streaming) - modify

**Analog:** itself. The generator already takes an injected `is_disconnected` callable (line 62 `while not await is_disconnected():`), so the change is only in the route (lines 73-80):
```python
@router.get("/api/stream/prices")
async def stream_prices(request: Request) -> StreamingResponse:
    cache: PriceCache = request.app.state.price_cache
    return StreamingResponse(
        price_events(cache, request.is_disconnected),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
```
Replace `request.is_disconnected` with a local `should_stop()` that checks `getattr(request.app.state, "shutting_down", None)` then the disconnect. `price_events` signature stays unchanged, so existing `test_stream.py` tests keep passing.

### `backend/tests/test_shutdown.py` (test)

**Analog A:** `backend/tests/market/test_stream.py` lines 60-76 (injected stop callable, drains the generator):
```python
def _disconnect_after(n_checks: int):
    checks = iter([False] * n_checks + [True])
    async def is_disconnected():
        return next(checks)
    return is_disconnected

async def test_stream_sends_state_immediately_then_stops_on_disconnect():
    cache = PriceCache()
    cache.update("AAPL", 190.0, 190.0)
    gen = price_events(cache, _disconnect_after(3), poll_interval=0)
    events = [e async for e in gen]
    assert events[0] == "retry: 2000\n\n"
```
**Analog B:** `backend/tests/test_app.py` lines 1-45: module docstring, imports `from app.main import app, lifespan`, fixture
```python
@pytest.fixture
async def running_app(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    async with lifespan(app):
        yield app
```
and `async with lifespan(app): ...` then assert after exit (`test_shutdown_stops_the_source`). Use this for "lifespan installs and restores SIGTERM handler" (`signal.getsignal` before/inside/after).
**Route-level test:** `tests/asgi.py::read_stream(app, path, chunks_wanted, timeout=5.0)` (line 11) drives endless ASGI streams; set `app.state.shutting_down.set()` and assert the stream ends.
**Fixtures available automatically** (`backend/tests/conftest.py` lines 1-33): `isolate_db` (autouse DB_PATH to tmp), `mock_llm` (autouse `LLM_MOCK=true`, deletes `OPENAI_API_KEY`), `db_path`; `LITELLM_MODE=PRODUCTION` and `LITELLM_LOCAL_MODEL_COST_MAP=True` set before imports. A subprocess uvicorn test must pass the same env explicitly (`FINALLY_DB_PATH=tmp`, `LLM_MOCK=true`, no `OPENAI_API_KEY`, `LITELLM_LOCAL_MODEL_COST_MAP=True`) and never inherit the repo `.env`. `asyncio_mode = "auto"`: plain `async def test_...`.

### `.dockerignore` (config)

**Analog:** `.gitignore` already excludes `.env`, `.envrc`, `.venv` (lines 138-140), `node_modules/` (213), `/frontend/out/` (215), `db/finally.db*` / `db/*` with `!db/.gitkeep` (210-219). Mirror those, plus RESEARCH's list (`**/.venv`, `**/node_modules`, `frontend/out`, `backend/static`, `**/*.db*`, `.planning`, `test/`, `scripts/`).

### `.env.example` (config)

Current content (verified, 9 lines): `OPENAI_API_KEY=` / `MASSIVE_API_KEY=` / `LLM_MOCK=false`, comments on their own lines, no quotes. Only add a header comment; values stay unquoted (Pitfall 6). Empty `OPENAI_API_KEY=` is already treated as absent: `backend/app/llm/client.py:47-55`:
```python
if os.environ.get("LLM_MOCK", "").strip().lower() == "true":
    log.info("Chat LLM: mock responses (LLM_MOCK=true)")
...
api_key = os.environ.get("OPENAI_API_KEY", "").strip()
...
log.info("Chat LLM: unavailable (no OPENAI_API_KEY)")
```
So P3-4 is confirmed: mock checked first, blank key = 503.

### `Dockerfile`

No tracked analog. Use RESEARCH "Code Examples -> Dockerfile" verbatim. Repo facts it relies on: `frontend/next.config.ts` production shape is `output: "export"`, `images: { unoptimized: true }` (build -> `frontend/out`); `frontend/package.json` `"build": "next build"`; `backend/app/main.py:41` `resolve_static_dir()` honours `FINALLY_STATIC_DIR`; `create_app` serves the frontend only if `index.html` exists. Add `ENV LITELLM_MODE=PRODUCTION` too (same reason as `backend/tests/conftest.py` lines 3-7: stops `import litellm` loading a `.env`).

### `test/support/money.ts` (utility, transform)

**Analog:** `frontend/lib/format.ts` line 10 `const MINUS = "−";` (U+2212) and lines 14-19 `Intl.NumberFormat("en-US", {style:"currency", currency:"USD", 2/2 digits})`. Copy RESEARCH "Money helper"; keep the two in sync.

### `test/support/ids.ts` (utility) - REAL selectors (Phase 3 landed)

Non-chat ids: use RESEARCH "Selector map" (verified there). Chat ids actually shipped (grep of `frontend/features/chat/`, supersedes RESEARCH P3-7):

| id | Source | Extra attributes |
|---|---|---|
| `chat-input` | `Composer.tsx:98` | |
| `chat-send` | `Composer.tsx:121` | |
| `chat-message` | `ChatMessage.tsx:67, 90` | `data-role="assistant"` + `data-status={item.status}` / `data-role="user"` |
| `chat-receipt` | `Receipt.tsx:61-63` | `data-kind={receipt.kind}`, `data-status={status}` |
| `chat-loading` | `MessageList.tsx` (line ~78) | |
| `chat-skeleton` | `MessageList.tsx` (history loading) | |
| `chat-log` | `MessageList.tsx:131` | |
| `chat-unavailable` | `MessageList.tsx:150` (PanelState), also `ChatRail.tsx:32` area | heading `"AI chat needs an API key"`, body starts `"Add OPENAI_API_KEY to the .env file..."` (`MessageList.tsx:31-33`) |
| `chat-empty`, `chat-history-error` | `MessageList.tsx:159, 141` | |
| `chat-error`, `chat-retry` | `ChatMessage.tsx:43, 52` | |
| `chat-panel` | `ChatPanel.tsx` (`testId="chat-panel"`) | |
| `chat-rail`, `chat-expand`, `chat-collapse`, `chat-toggle`, `chat-drawer`, `chat-close` | `ChatRail.tsx:25,31`, `ChatDock`/`ChatToggle`/`ChatDrawer` | layout states; specs at 1600 px may find the dock collapsed to `chat-rail` -> click `chat-expand` if visible |

There is no `chat-notice`; the 503 UI is `chat-unavailable`. Note `chat-unavailable` only shows when there is no conversation (`MessageList.tsx:148`). Confirm exact `data-kind` / `data-status` values in `Receipt.tsx` before asserting (likely `trade|watchlist`, `executed|failed`).

### Mock-LLM text (chat specs)

`backend/app/llm/mock.py` lines 15-39 match PLAN.md §9 exactly: `"buy"` -> `"Buying 1 share of AAPL."`, `"sell"` -> `"Selling 1 share of AAPL."`, `"add"` -> `"Adding PYPL to your watchlist."`, `"remove"` -> `"Removing PYPL from your watchlist."`. Confirms P3-2. Use messages `buy AAPL`, `sell AAPL`, `add PYPL`, `remove PYPL`, `hello` (Pitfall 9).

### `test/package.json` / `test/playwright.config.ts`

**Analog:** `frontend/package.json` scripts style (lines 5-11): `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`. Mirror: `"test": "playwright test --project=e2e --project=nokey"`, `"test:packaging": "playwright test --project=packaging"`, `"typecheck": "tsc --noEmit"`. Exact pins (frontend pins exact versions, e.g. `"clsx": "2.1.1"`). Config skeleton: RESEARCH "test/playwright.config.ts".

### `COVERAGE.md` (TEST-01/02 audit)

**Analog:** `.planning/phases/01-backend-trading-api/COVERAGE.md`. Chat/LLM rows now have real tests: `backend/tests/llm/test_{client,litellm_client,prompt,schema,smoke}.py`, `backend/tests/api/test_chat{,_execution,_failures}.py`; frontend `features/chat/{ChatPanel,ChatLayout,Composer,Receipt}.test.tsx`, `lib/chat/{chatStore,chatLayoutStore}.test.ts`.

## Shared Patterns

### Python file header / style (apply to main.py edits, test_shutdown.py)
Module docstring first line (see `backend/tests/test_app.py:1`, `backend/app/main.py:1`); `log = logging.getLogger(__name__)`, `%s` log formatting; `# --- section ---` dividers; cite `(PLAN.md §11)`; ruff line length 100.

### Loopback-only + names
`127.0.0.1:` on every `-p` / `ports:` (scripts, compose, E2E harness ports 8001/8002/8003/8004). E2E containers `finally-e2e*`, never `finally-data` or port 8000, no `--env-file .env` on E2E containers.

### Env isolation in tests
Backend: autouse `mock_llm` + `isolate_db` (conftest). E2E: explicit `-e LLM_MOCK=true` only. Never read root `.env`.

### Same-origin guard
`backend/app/api/deps.py:51-53`: requests with no `Origin` header pass, so Playwright `request.post('/api/portfolio/reset')` in `beforeEach` works.

## No Analog Found

| File | Role | Reason | Use |
|---|---|---|---|
| `Dockerfile`, `.dockerignore` | config | first container files | RESEARCH Pattern 1/2 + Code Examples |
| `docker-compose.yml` | config | new | RESEARCH Pattern 4b |
| `scripts/*.sh`, `scripts/*.ps1` | host utility | new (prior art only in untracked history `e44eb92`) | RESEARCH Patterns 4/5 |
| `.gitattributes` | config | new | Pitfall 7 |
| `test/global-*.ts`, `test/support/{docker,app}.ts`, all specs | E2E harness | no Playwright in repo | RESEARCH Patterns 6-8, Code Examples |

## Metadata

**Analog search scope:** `backend/app`, `backend/tests`, `frontend/features/chat`, `frontend/lib`, root config files
**Files scanned:** ~25
**Pattern extraction date:** 2026-12-16
