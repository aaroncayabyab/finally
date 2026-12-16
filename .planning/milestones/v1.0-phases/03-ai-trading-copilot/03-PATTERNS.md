# Phase 3: AI Trading Copilot - Pattern Map

**Mapped:** 2026-12-15
**Files analyzed:** 27 (new + modified)
**Analogs found:** 25 / 27

All analog paths are git-tracked (verified with `git ls-files`).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `backend/app/errors.py` (EDIT) | model (domain errors) | n/a | itself (`TradeRejected`, `NotOnWatchlist`) | exact |
| `backend/app/llm/__init__.py` (NEW) | package surface | n/a | `backend/app/market/__init__.py` (`__all__` re-exports) | exact |
| `backend/app/llm/schema.py` (NEW) | model | transform | `backend/app/api/schemas.py` (Pydantic + `ConfigDict(extra="forbid")`) | role-match |
| `backend/app/llm/client.py` (NEW) | service (strategy + factory) | request-response | `backend/app/market/factory.py` + `interface.py` | role-match |
| `backend/app/llm/mock.py` (NEW) | service | request-response | `backend/app/market/simulator.py` (deterministic impl of seam) | partial; RESEARCH Pattern 1 gives the code |
| `backend/app/llm/litellm_client.py` (NEW) | service | request-response (external HTTP) | `backend/app/market/massive_source.py` (lazy import, error classification, timeouts) | role-match |
| `backend/app/llm/prompt.py` (NEW) | utility | transform | none | no analog |
| `backend/app/services/chat.py` (NEW) | service | request-response + CRUD | `backend/app/services/portfolio.py` (`Portfolio` class, lock, `asyncio.to_thread` units) | exact |
| `backend/app/services/portfolio.py` (EDIT) | service | CRUD | itself (`_trade_unit`, `_add_watch_unit`, `Portfolio.trade`) | exact |
| `backend/app/api/chat.py` (NEW) | route | request-response | `backend/app/api/watchlist.py` | exact |
| `backend/app/api/schemas.py` (EDIT: `ChatRequest`) | model | validation | `WatchlistAddRequest`/`TradeRequest` in same file | exact |
| `backend/app/api/errors.py` (EDIT) | middleware | request-response | itself (`_rejected`, `_not_on_watchlist` handlers) | exact |
| `backend/app/api/deps.py` (EDIT: `get_chat_service`) **Superseded by plan 03-01: not edited; `get_chat_service` lives in `app/api/chat.py`** | provider | n/a | `get_portfolio` in same file | exact |
| `backend/app/api/__init__.py` (EDIT) **Superseded by plan 03-01: not edited; `main.py` includes the chat router directly** | route registry | n/a | itself | exact |
| `backend/app/main.py` (EDIT lifespan) | config | n/a | itself (Portfolio on `app.state`) | exact |
| `backend/tests/api/test_chat.py`, `tests/services/test_chat.py`, `tests/llm/*` (NEW) | test | — | `backend/tests/api/conftest.py`, `tests/api/test_watchlist.py`, `tests/services/test_concurrency.py` | exact |
| `frontend/lib/api/types.ts`, `endpoints.ts` (EDIT) | utility | request-response | `endpoints.ts` (`postWatchlist`, `getWatchlist`) | exact |
| `frontend/lib/chat/chatStore.ts` (NEW) | store | event-driven | `frontend/lib/ui/toastStore.ts` (vanilla Zustand + module functions) and `lib/account/accountStore.ts` | exact |
| `frontend/lib/ui/highlightStore.ts` (NEW) | store | event-driven (timers) | `frontend/lib/ui/toastStore.ts` (module-level timers, `_reset...ForTests`) | exact |
| `frontend/lib/account/actions.ts` (EDIT: reset clears chat) | service | request-response | itself | exact |
| `frontend/lib/format.ts` (EDIT: `formatChatTime`) | utility | transform | existing formatters in same file (cached `Intl.DateTimeFormat`) | exact |
| `frontend/features/chat/{ChatPanel,MessageList,Receipt,Composer}.tsx` (NEW) | component | request-response | `frontend/features/watchlist/WatchlistPanel.tsx` (Panel + PanelState + store selectors) | role-match |
| `frontend/features/Workstation.tsx` (EDIT) | component | n/a | itself | exact |
| `frontend/features/{watchlist,positions,heatmap}/*` (EDIT: `data-highlight="ai"`) | component | event-driven | `WatchlistPanel.tsx` panel-local glow (being replaced) | exact |
| `frontend/next.config.ts` (EDIT dev proxyTimeout) | config | n/a | itself (lines 24-32) | exact |
| Frontend tests (`features/chat/*.test.tsx`, `lib/chat/chatStore.test.ts`) | test | — | `frontend/features/watchlist/*.test.tsx`, `features/Workstation.test.tsx` | exact |

## Pattern Assignments

### `backend/app/errors.py` (EDIT)
Add `LLMUnavailable`, `LLMFailed`, `LLMTimeout`, `ChatBusy` in the same shape (lines 5-12): path comment line 1, class docstring naming the PLAN.md section and the HTTP code it maps to.
```python
class TradeRejected(ValueError):
    """A trade that breaks a trade rule: insufficient cash, insufficient shares or no cached
    price (PLAN.md §8). The API layer maps it to HTTP 400."""
```

### `backend/app/api/errors.py` (EDIT)
Import the new errors next to `NotOnWatchlist, TradeRejected` and add one handler each inside `install_error_handlers`, before the catch-all `Exception` handler (which must stay last):
```python
    @app.exception_handler(TradeRejected)
    async def _rejected(_: Request, exc: TradeRejected) -> JSONResponse:
        return _detail(400, str(exc))
```
Map: LLMUnavailable→503, LLMFailed→502, LLMTimeout→504, ChatBusy→409. Messages must be human text; never pass exception internals from LiteLLM (the 500 handler shows the no-leak rule).

### `backend/app/api/chat.py` (NEW) — analog `backend/app/api/watchlist.py`
```python
"""Chat routes: GET/POST /api/chat (PLAN.md §8-9). ... carries the same-origin guard (decision D-01)."""
from typing import Annotated
from fastapi import APIRouter, Depends
from app.api.deps import get_chat_service, require_same_origin
from app.api.schemas import ChatRequest
from app.services.chat import ChatService

router = APIRouter(prefix="/api/chat")

@router.get("")
async def list_chat(service: Annotated[ChatService, Depends(get_chat_service)]) -> dict[str, object]:
    return {"messages": await service.history()}

@router.post("", dependencies=[Depends(require_same_origin)])
async def send(body: ChatRequest, service: Annotated[...]) -> dict[str, object]: ...
```
(Copy watchlist.py lines 1-36 structure: docstring, `router` with prefix, `Annotated[..., Depends(...)]`, `dependencies=[Depends(require_same_origin)]` on POST — deps.py docstring explicitly says chat POST must declare it.)
> **Superseded in part (plan 03-01):** import only `require_same_origin` from `app.api.deps`; define `get_chat_service` in this module (see the `deps.py` note below).

### `backend/app/api/__init__.py` (EDIT)
> **Superseded (plan 03-01, import-cycle decision):** do not edit this file. `app/services/chat.py` imports `app.api.schemas`, which runs `app/api/__init__.py`; if that init imported the chat router, importing `app.services.chat` first would fail on a partially initialized module. `main.py` imports the chat router as `chat_router` and includes it after `api_router` and before `api_not_found`. `backend/tests/test_import_cycles.py` guards this. The original pattern is kept below for reference only.

Add `from app.api.chat import router as chat_router` and `api_router.include_router(chat_router)` alongside the watchlist line; `api_not_found` stays last in main.

### `backend/app/api/deps.py` (EDIT)
> **Superseded (plan 03-01, same import-cycle decision):** do not edit this file. `get_chat_service(request)` is defined in `app/api/chat.py` itself and returns `request.app.state.chat_service`; `app/api/chat.py` still imports `require_same_origin` from `app.api.deps`. The original pattern is kept below for reference only.

```python
def get_portfolio(request: Request) -> Portfolio:
    return request.app.state.portfolio
```
Add `get_chat_service` returning `request.app.state.chat_service` identically.

### `backend/app/api/schemas.py` (EDIT)
`ChatRequest(BaseModel)` with `model_config = ConfigDict(extra="forbid")`, `message: str = Field(min_length=1, max_length=...)`, strip via validator; add to `__all__`. Note that `Ticker` (`Annotated[str, AfterValidator(normalize_ticker)]`) and `TradeRequest` are reusable for validating LLM trades in the chat executor (module docstring: "shared by the HTTP routes and the chat executor").

### `backend/app/services/portfolio.py` (EDIT) and `backend/app/services/chat.py` (NEW)
Unit-of-work pattern (lines 128-162): module-level sync `_xxx_unit` functions using `transaction()` / `read_transaction()`, called via `asyncio.to_thread` under `self._lock`:
```python
def _trade_unit(ticker, side, quantity, fill, prices) -> TradeResult:
    """... Runs on a worker thread."""
    with transaction() as conn:
        result = trading.apply_trade(conn, ticker, side, quantity, fill, utc_now_iso())
        _record_snapshot(conn, prices, result.executed_at)
        return result
```
Async wrapper (lines 174-193):
```python
        async with self._lock:
            entry = self._cache.get(ticker)
            fill = Decimal(str(round(entry.price, 2))) if entry is not None else None
            if fill is None or not fill.is_finite() or fill <= 0:
                raise TradeRejected(f"No price available for {ticker}")
            prices = self._price_map()
            result = await asyncio.to_thread(_trade_unit, ticker, side, quantity, fill, prices)
            await self._sync_priced_tickers()
            return result
```
- `_locked` variants: split the body inside `async with self._lock:` into `_trade_locked` / `_add_watch_locked` / `_remove_watch_locked` so `apply_chat_turn` can take the lock once and run watchlist changes then trades, catching `TradeRejected`/`NotOnWatchlist` per action into result dicts.
- Chat insert/read units: new `_chat_insert_unit` / `_chat_history_unit` following `_add_watch_unit` (parameterized SQL, `DEFAULT_USER`, `utc_now_iso()`); history = last 20 ordered oldest first (`ORDER BY id DESC LIMIT 20` then reverse). Table `chat_messages` already in `_RESET_TABLES` (line 109), so reset already clears chat.
- `ChatService`: class like `Portfolio` (constructor injection `(portfolio, llm_client, cache)`, built in lifespan). Busy guard = a separate `asyncio.Lock` checked with `.locked()` → raise `ChatBusy`; LLM call happens OUTSIDE the portfolio lock so trades/SSE continue.
- Frozen slotted dataclass with `to_dict()` for wire records (copy `TradeResult`, `backend/app/services/trading.py` lines 30-48).

### `backend/app/llm/client.py` + `litellm_client.py` — analog `backend/app/market/factory.py`, `massive_source.py`
- Factory reads env at startup, logs the choice once with `log.info`, lazily imports the heavy backend inside the function (`from .massive_source import MassiveDataSource` inside `create_market_data_source`). Same for `import litellm` inside `LiteLLMClient.__init__`.
- Order: `LLM_MOCK=true` → `OPENAI_API_KEY` present → `UnavailableLLMClient` (raises `LLMUnavailable`).
- Error classification like `MassiveDataSource._poll_once`: catch timeout → `LLMTimeout`, other API errors / JSON / validation → `LLMFailed`; `log.warning("LLM call failed (%s): %s", ...)` with `%s` formatting; never put the key in logs.
- Module `log = logging.getLogger(__name__)`.

### `backend/app/llm/__init__.py`
Copy `backend/app/market/__init__.py` style: re-exports + `__all__`. `app.llm` must not import `app.services` or `app.api`.

### `backend/app/main.py` (EDIT)
In `lifespan`, after `app.state.portfolio = portfolio` (line ~77): `app.state.chat_service = ChatService(portfolio, create_llm_client(), cache)`. Env read at lifespan start so tests can monkeypatch (`SNAPSHOT_SECONDS` comment pattern).

### Backend tests — analog `backend/tests/api/conftest.py`
Use `running_app` / `client` / `frozen_cache` fixtures; set `monkeypatch.setenv("LLM_MOCK", "true")` before `lifespan`. Set exact prices with `frozen_cache.update(...)`. Concurrency tests copy `backend/tests/services/test_concurrency.py`. New `tests/llm/__init__.py` package for schema/mock/litellm tests.

### `frontend/lib/api/endpoints.ts` + `types.ts` (EDIT)
```ts
export async function getWatchlist(): Promise<WatchlistEntry[]> {
  return required(await apiFetch<{ tickers: WatchlistEntry[] }>("/api/watchlist")).tickers;
}
export async function postWatchlist(ticker: string): Promise<WatchlistEntry> {
  return required(await apiFetch<WatchlistEntry>("/api/watchlist", json({ ticker })));
}
```
Add `getChat(): Promise<ChatMessage[]>` (unwrap `.messages`) and `postChat(message)` with `json({ message })`. Errors surface as `ApiError` with `status` (503/502/504/409 branches in the store).

### `frontend/lib/chat/chatStore.ts` and `frontend/lib/ui/highlightStore.ts` (NEW) — analog `frontend/lib/ui/toastStore.ts`
```ts
// frontend/lib/ui/toastStore.ts
// <purpose, spec reference>
import { createStore } from "zustand/vanilla";
export const toastStore = createStore<ToastState>()(() => ({ toasts: [] }));
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
export function pushToast(...) { ... toastStore.setState({ toasts }); timers.set(id, setTimeout(...)); }
export function _resetToastsForTests(): void { for (const t of timers.values()) clearTimeout(t); ... }
```
Path comment on line 1, vanilla store, actions as exported module functions (not store methods), timers module-level and cleared, a `_reset...ForTests` export. highlightStore keeps `{seq, until, source}` per ticker; expose `useHighlight(ticker)` narrow selector.

### `frontend/lib/account/actions.ts` (EDIT)
Follow `trade()` (lines ~29-33): await the API call, then `Promise.all([refreshPortfolio(), refreshHistory()])`, return `ActionResult` with `changedTickers`. Reset additionally calls the chat store clear. Chat turn results call the same refresh functions (header comment already anticipates "Phase 3 chat actions call the same refresh functions").

### `frontend/features/chat/*` (NEW) — analog `frontend/features/watchlist/WatchlistPanel.tsx`
Use `Panel`/`PanelState` from `components/Panel.tsx`, `Button`/`IconButton` from `components/Button.tsx`, `Skeleton`, `pushToast`; read stores via `useStore(store, selector)` narrow selectors. Composer copies `components/Input.tsx` classes onto a `<textarea>` (03-UI-SPEC). Render server text as plain React text.

### `frontend/features/{watchlist,positions,heatmap}` (EDIT)
Replace the panel-local glow state in `WatchlistPanel.tsx` with `highlightStore` (`source: "user"`), and add `data-highlight="ai"` attributes on `WatchlistRow`, positions rows and heatmap tiles per 03-UI-SPEC.

## Shared Patterns

- **File header:** Python: `# backend/app/<path>.py` line 1 then module docstring citing PLAN.md §; TS: `// frontend/<path>` line 1 then purpose comments.
- **Errors:** domain `ValueError`/`LookupError` subclasses in `app/errors.py`, mapped centrally in `app/api/errors.py`; `{"detail": str}` only.
- **Same-origin guard:** `dependencies=[Depends(require_same_origin)]` on POST `/api/chat`.
- **DB:** `transaction()` (BEGIN IMMEDIATE) / `read_transaction()` in sync `_unit` functions run with `asyncio.to_thread`; parameterized SQL; `DEFAULT_USER`.
- **Locking:** all account writes under `Portfolio._lock`; never hold it during the LLM call.
- **Logging:** module `log`, `%s` formatting, `log.exception` only for unexpected errors.
- **Frontend stores:** vanilla Zustand, module-level actions, test reset hook.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `backend/app/llm/prompt.py` | utility | transform | No prompt-building code exists; use RESEARCH.md prompt section |
| `backend/app/llm/mock.py` | service | request-response | No keyword-table mock exists; RESEARCH Pattern 1 provides full code |

## Metadata

**Analog search scope:** `backend/app/**`, `backend/tests/**`, `frontend/lib/**`, `frontend/features/**`, `frontend/components/**`
**Files scanned:** ~20
**Pattern extraction date:** 2026-12-15
