# Phase 3: AI Trading Copilot - Research

**Researched:** 2026-12-15
**Domain:** LLM structured-output chat (LiteLLM → OpenAI `gpt-6-luna`) that auto-executes trades through an existing FastAPI service layer, plus a Next.js chat sidebar wired into existing Zustand stores
**Confidence:** HIGH for backend integration points and LiteLLM mechanics (read from the repo and the LiteLLM 1.113.4 / openai 3.69.1 wheel source). MEDIUM for live `gpt-6-luna` behavior (strict schema acceptance, latency, timeout exception path), which only the real-model smoke call can confirm.

<user_constraints>
## User Constraints (from CONTEXT.md)

No CONTEXT.md exists for this phase. The user chose to continue without `/gsd-discuss-phase`. The binding constraints are:

### Locked Decisions
- `planning/PLAN.md` §8–§9 is the contract: the `POST /api/chat` / `GET /api/chat` shapes, status codes 502/503/504, the auto-execution order (watchlist changes, then trades, in order, independently), nothing executed or stored on LLM failure, and the mock keyword table.
- REQUIREMENTS.md CHAT-01..09 and CHATUI-01..05, including the approved deviations CHAT-08 (≤10 trades and ≤10 watchlist changes per reply; extras reported as failed) and CHAT-09 (one chat request at a time; a concurrent one waits or is rejected cleanly).
- CHAT-02: LiteLLM pinned to an exact version ≥ 1.101.0, async, `gpt-6-luna`, strict structured outputs (`message`, `trades`, `watchlist_changes`, all required), `reasoning_effort="low"`, 30 s timeout, no retries.
- STATE.md Phase 1 decision D-3: the chat executor validates each LLM trade with `TradeRequest.model_validate` and maps a validation error to a failed per-trade result.
- 02-UI-SPEC.md "Phase 3 Reservations (chat sidebar)" and the reserved `data-highlight="ai"` test hook (quoted in the Frontend section below).
- Orchestrator: no live LLM calls during research; the real-model smoke call is an execution task.

### Claude's Discretion
Everything PLAN.md and REQUIREMENTS.md leave open. This research recommends: Open Decision 10 (schema construction), the CHAT-09 behavior (reject with 409), the message length cap, where chat persistence lives, the highlight-store design, and the test-id list for the Phase 3 UI-SPEC. Each recommendation is marked so the planner can confirm or change it.

### Deferred Ideas (OUT OF SCOPE)
- v2 AIX-01..03 (suggested prompt chips, clickable receipts, "Thinking… N s" timer).
- Token-by-token streaming, confirmation dialogs, proactive AI messages (REQUIREMENTS.md Out of Scope).
- Packaging and Docker env (`LITELLM_*` ENV lines in the Dockerfile) belong to Phase 4. This research notes them so Phase 4 can pick them up.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| CHAT-01 | `POST /api/chat` returns the complete JSON in PLAN.md's shape | §Response shapes (verbatim PLAN.md quote); `app/api/chat.py` route pattern; Pattern 5 |
| CHAT-02 | LiteLLM exact pin, async, `gpt-6-luna`, strict schema, `reasoning_effort="low"`, 30 s, no retries | Standard Stack; Pattern 2 (call shape verified against 1.113.4 source); Pitfalls 1–4 |
| CHAT-03 | Prompt has system prompt, portfolio context, last 20 messages with action results | Pattern 3 (prompt builder); Pitfall 9 (history order) |
| CHAT-04 | Watchlist first, trades in order, independent, same validation and service layer | Pattern 4 (`Portfolio.apply_chat_turn`); D-3 `TradeRequest` validation |
| CHAT-05 | All messages and action results stored; `GET /api/chat` oldest first | Pattern 4/5; `chat_messages` schema (verbatim) |
| CHAT-06 | Failure, timeout, malformed: nothing executed or stored; 502/504/503 | Pattern 2 exception mapping; Pitfall 2, 3 |
| CHAT-07 | `LLM_MOCK=true` keyword table, same path | Pattern 1 (mock client, verbatim table) |
| CHAT-08 | ≤10 trades / ≤10 watchlist changes; extras failed | Pattern 4 (cap before execution); Pitfall 6 |
| CHAT-09 | One chat at a time | Pattern 5 (single-flight guard, 409) |
| CHATUI-01 | Docked, collapsible sidebar; history from `GET /api/chat`; survives refresh | Frontend Integration §Layout, §Chat store |
| CHATUI-02 | Loading indicator; Send disabled while pending | Frontend §Chat store states |
| CHATUI-03 | Inline receipts / failures | Frontend §Types and receipts |
| CHATUI-04 | Failed message + Retry; persistent 503 notice | Frontend §Error handling |
| CHATUI-05 | ~1.5 s accent glow on affected rows and tiles | Frontend §Highlight store; Pitfall 12 (SVG tiles) |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

From `./CLAUDE.md` (with `planning/PLAN.md`) and `./.claude/CLAUDE.md`:

- **Stack fixed:** FastAPI + uv (Python 3.12), SQLite (plain `sqlite3`, no ORM), Next.js static export + TypeScript + Tailwind + Recharts + EventSource, LiteLLM ≥ v1.101.0 → `gpt-6-luna`, Structured Outputs.
- **Single process, single uvicorn worker.** No new workers or processes.
- **Contract:** API shapes, status codes, trade rules and the mock-LLM table follow PLAN.md exactly.
- **Without an OpenAI key:** everything except chat works; chat returns a clear 503.
- **Security:** publish on `127.0.0.1` only; never log `OPENAI_API_KEY`.
- **Python conventions:** ruff (`E,F,W,I,UP,B`, line length 100, py312), module docstring with the path comment on line 1, logger named `log`, `%s` logging, `X | None`, `datetime.UTC`, frozen slotted dataclasses for records, domain errors subclass `ValueError`/`LookupError` and are mapped in `app/api/errors.py`, `connect()`/`transaction()` context managers with parameterized SQL, keyword DI for tunables (`timeout`, clients), explicit return types, `# --- section ---` dividers, cite PLAN.md sections in docstrings.
- **New HTTP calls** use a shared client created lazily and closed on shutdown; the API key goes in a header, never in a URL.
- **GSD workflow:** file changes go through `/gsd-execute-phase`.
- Do not read `.env`. (It holds a real `OPENAI_API_KEY`; see Pitfall 5 for why this matters at runtime too.)

## Summary

Phase 1 and Phase 2 already built every integration point this phase needs. The backend has one `Portfolio` service holding an `asyncio.Lock` that owns every write (trade, watchlist, reset, snapshots), `TradeRequest` and `normalize_ticker` for validation, a `{"detail": str}` error layer, the same-origin guard (its docstring already names "the Phase 3 chat POST"), and a `chat_messages` table that reset already clears. The frontend has vanilla Zustand stores outside React (`accountStore` with `refreshPortfolio/refreshWatchlist/refreshHistory/loadAll`), mutation helpers that return `changedTickers` "for highlighting them in the UI", a `highlight-accent` CSS utility reserved for "AI did this", and an empty `<aside data-slot="chat">` in the grid. So Phase 3 is mostly additive: an `app/llm/` package, a chat service, two routes, a chat store, a chat panel and a shared highlight store.

The LiteLLM questions were resolved from the 1.113.4 wheel source (no live calls). Passing a Pydantic model as `response_format` makes LiteLLM call the OpenAI SDK's `to_strict_json_schema` and send `strict: True`. Pydantic 2.14.4 with `extra="forbid"` already emits a schema that meets the strict rules (all fields required, `additionalProperties: false`, `$defs`/`$ref`), confirmed by generating it locally. `num_retries=0` sets the OpenAI client's `max_retries=0` (otherwise LiteLLM's OpenAI handler defaults to 2). A timeout surfaces as `litellm.Timeout`, a subclass of `openai.APITimeoutError` and so of `openai.APIConnectionError`, which means the `except` order matters. `temperature` must not be sent: with `reasoning_effort="low"`, LiteLLM raises `UnsupportedParamsError` for any value other than 1. Two hazards are not in the project research. `import litellm` calls `dotenv.load_dotenv()` unless `LITELLM_MODE` is set to something other than `DEV`, so a local run or a test session can silently pick up the real `OPENAI_API_KEY` from the repo's `.env`. And the Next.js dev proxy cuts proxied requests at 30 s, which races the backend's own 30 s LLM timeout.

**Primary recommendation:** Build the mock client and the full execution path first, with no LiteLLM dependency. Then add `litellm==1.113.4` behind a human-verify checkpoint and a `LiteLLMClient` that sends a hand-built strict `response_format` dict generated from one Pydantic model (Open Decision 10, resolved as "Pydantic source of truth plus a strict-rules unit test on the exact dict sent"). Run chat actions and their persistence inside one `Portfolio` lock (`apply_chat_turn`), and reject a concurrent chat with 409.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| LLM call, schema, prompt, mock | API / Backend (`app/llm/`) | — | The key never reaches the browser, and the 30 s timeout and failure mapping are server-side |
| Action validation (ticker, side, quantity) | API / Backend (`TradeRequest`, `normalize_ticker`) | — | Same rules as manual trades (CHAT-04, D-3) |
| Action execution and chat persistence | API / Backend (`Portfolio`) | Database (one `BEGIN IMMEDIATE` per unit) | FOUND-06 single write path; reset atomicity |
| Single-flight guard | API / Backend (`ChatService`) | Browser (Send disabled) | The server guard is authoritative; the browser lockout is UX |
| Chat history persistence | Database (`chat_messages`) | — | Survives refresh (CHATUI-01) |
| Conversation UI, pending/failed/retry state | Browser (chat store, vanilla Zustand) | — | Local echo of the user's text only; never optimistic trades |
| Refetch after actions, "AI did this" glow | Browser (`accountStore`, new highlight store) | — | PLAN §10: refetch after each chat action |
| Live prices during chat | Browser (EventSource) | Backend (non-blocking `acompletion`) | FOUND-03: SSE keeps ticking during a 30 s call |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `litellm` | `==1.113.4` (exact pin) | `acompletion` → OpenAI `gpt-6-luna` | Fixed by PLAN.md §9. Released 2026-12-13 `[CITED: pypi.org/pypi/litellm/json]`. Its bundled cost map has a `gpt-6-luna` row with `"litellm_provider": "openai"`, `"supports_response_schema": true` and `"supports_none_reasoning_effort": true` `[VERIFIED: litellm 1.113.4 wheel, model_prices_and_context_window_backup.json]`. Already the version in STACK.md |
| `pydantic` | 2.14.4 (already locked) | LLM reply schema, `ChatRequest` | Already an explicit dependency `[VERIFIED: backend/pyproject.toml]` |
| `openai` | 3.69.1 (transitive, resolved by uv) | Exception base classes and SDK used by LiteLLM | Comes in with litellm (`openai<4.0.0,>=2.20.0`) `[CITED: pypi.org/pypi/litellm/json]`. Do not import `openai` directly in app code; use `litellm.Timeout` / `litellm.exceptions` |

**Resolution probe (scratch copy, project untouched):** adding `"litellm==1.113.4"` to a copy of `backend/pyproject.toml` and running `uv lock` resolved cleanly. Every existing pin stayed the same (fastapi 0.168.1, starlette 1.10.0, uvicorn 0.57.0, httpx 0.29.0, pydantic 2.14.4, pydantic-core 2.50.5, anyio 4.16.0). Locked packages went from 37 to 83 (openai 3.69.1, aiohttp 3.14.5, tiktoken 0.14.0, tokenizers 0.23.3, boto3 1.45.1 and others). `[VERIFIED: uv 0.12.15 lock in $TMPDIR]`

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none new on the frontend) | — | Chat store uses `zustand` 5.1.0, icons from `lucide-react` 1.91.0, formatters from `lib/format.ts` | Already installed `[VERIFIED: frontend/package.json]` |
| `respx` | — | — | **Not needed.** Inject a fake completion function into `LiteLLMClient` instead (Pattern 2) |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-built `response_format` dict from `LLMReply.model_json_schema()` | Pass the `LLMReply` class to `response_format=` | Both work on 1.113.4. The class path runs `openai.lib._pydantic.to_strict_json_schema` inside LiteLLM, so what goes on the wire depends on two library versions. The dict path sends exactly what the unit test checks. Recommended: dict |
| 409 reject for a concurrent chat (CHAT-09) | Wait on the lock | Waiting turns a double-click into two executions of "buy 10 NVDA". Rejecting can't double-execute. Recommended: reject |
| `litellm==1.113.5` (released today, 2026-12-15) | `1.113.4` | 1.113.5 is hours old. Past compromises (1.82.7/8, 1.107.0) were live for 40 minutes to about 2.5 hours. Prefer the release that has had a few days of exposure: 1.113.4 |

**Installation (execution task, behind `checkpoint:human-verify`):**
```bash
cd backend && uv add "litellm==1.113.4"   # updates pyproject.toml and uv.lock (hashes recorded)
```

**Version verification:** PyPI JSON API on 2026-12-15: litellm latest 1.113.5 (2026-12-15T04:04:53), 1.113.4 (2026-12-13T04:22:26), requires-python `<3.16,>=3.10`. openai latest 3.69.1. `[CITED: pypi.org/pypi/litellm/json, pypi.org/pypi/openai/json]`

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `litellm` | PyPI | First upload 2023-07-27; 979 releases | not observed (seam lookup returned null) | github.com/BerriAI/litellm (PyPI `project_urls`) | [SUS]: seam lookup failed (all signals `null`). This is **no observation**, not a finding | Flagged. Planner adds `checkpoint:human-verify` before `uv add` |
| `openai` | PyPI (transitive) | First upload 2020-02-18; 492 releases | not observed | github.com/openai/openai-python | [SUS]: same seam lookup failure | Comes in transitively; covered by the same checkpoint |

`litellm` [WARNING: flagged as suspicious by the legitimacy seam. The lookup itself failed, so this is an unknown, not a negative signal. Verify before using.]

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `litellm`, `openai`. Both verdicts come from a failed seam lookup (`exists: null`, `publishedAt: null`). Manual PyPI JSON shows long-lived projects with official repositories.

**Supply-chain facts (from LiteLLM's own security posts, read this session):**
- `litellm` 1.82.7 and 1.82.8 were compromised on 2026-03-24 (a credential stealer; 1.82.8 shipped `litellm_init.pth`). `[CITED: docs.litellm.ai/blog/security-update-march-2026]`
- `litellm==1.107.0` was compromised on 2026-10-21, live on PyPI from 11:39:51 to 13:23 UTC. It shipped `cook.pth`, `sitecustomize.py` and a remote-code loader daemon. `[CITED: docs.litellm.ai/blog/security-incident-oct-21-2026]`
- Neither 1.82.7, 1.82.8 nor 1.107.0 appears in PyPI's current release index `[VERIFIED: PyPI JSON queried 2026-12-15]`.
- The 1.113.4 manylinux x86_64 wheel (sha256 `7f4d0044…ffe59`, matches PyPI) was unpacked and its `RECORD` scanned. It has 4,664 entries under `litellm/`, `litellm_cli/` and dist-info only, with **no** `.pth`, `sitecustomize` or `cook.py` entries. It does contain a native extension, `litellm/rust_bridge/_native.abi3.so`, and three console scripts (`lite`, `litellm`, `litellm-proxy`). `[VERIFIED: wheel RECORD scan]`

**Checkpoint content for the planner:** before `uv add`, a human confirms (1) no LiteLLM security advisory covers 1.113.4 (docs.litellm.ai blog security posts, GitHub advisories), (2) the `uv.lock` diff adds only the expected ~46 packages, and (3) `uv.lock` records the sha256 hashes. Phase 4's Dockerfile must use `uv sync --frozen`.

## Architecture Patterns

### System Architecture Diagram

```
Browser (chat panel)                                      Browser (other panels)
  │ user types, Send ──► chatStore.send(text)                ▲ refetch + glow
  │   local echo (pending), Send disabled                    │
  ▼                                                          │
POST /api/chat {message} ──► require_same_origin ──► ChatRequest (422 on empty/too long)
  │
  ▼
ChatService.send()
  ├─ busy? ──────────────────────────────────────────► 409 {"detail": "..."}   (nothing stored)
  ├─ client is Unavailable (no key, not mock) ───────► 503                       (nothing stored)
  ├─ build context: Portfolio.get_portfolio(), get_watchlist(), last 20 chat rows (to_thread)
  ├─ build messages: system prompt + context + history (with action results) + new user text
  ├─ LLMClient.complete(messages)      [no Portfolio lock held; SSE keeps ticking]
  │     Mock: keyword table ──────────────┐
  │     LiteLLM: await acompletion(...) ──┤── timeout ───────────────────────────► 504 (nothing stored)
  │                                       │── API error / refusal / bad JSON ────► 502 (nothing stored)
  │                                       ▼
  │                               LLMReply {message, trades[], watchlist_changes[]}
  ├─ cap: first 10 of each kept; extras pre-failed ("at most 10 …")
  ├─ validate each action (normalize_ticker / TradeRequest) → command | pre-failed result
  ▼
Portfolio.apply_chat_turn()   [ONE asyncio.Lock hold]
  ├─ for each watchlist change (in order): add/remove unit → commit → sync priced tickers
  ├─ for each trade (in order): fill from cache → trade unit + snapshot → commit → sync
  │     each failure → {"status": "failed", "error": "..."}; others still run
  └─ store user row + assistant row (actions JSON) in one BEGIN IMMEDIATE transaction
  ▼
200 {role:"assistant", content, actions:{watchlist_changes:[…], trades:[…]}, created_at}
  ▼
chatStore: append reply, mark user msg sent → if any action executed:
  await loadAll() → highlightStore.flash(executed tickers, "ai")
```

### Recommended Project Structure

```
backend/app/
├── llm/                      # NEW: no imports from app.services or app.api
│   ├── __init__.py           # exports LLMClient, LLMReply, create_llm_client
│   ├── schema.py             # LLMReply/LLMTrade/LLMWatchlistChange + response_format()
│   ├── client.py             # LLMClient Protocol, UnavailableLLMClient, create_llm_client()
│   ├── mock.py               # MockLLMClient (PLAN §9 table)
│   ├── litellm_client.py     # LiteLLMClient (lazy `import litellm` in __init__)
│   └── prompt.py             # SYSTEM_PROMPT, build_messages(context, history, text)
├── services/
│   ├── chat.py               # NEW: ChatService (guard, context, LLM, caps, validation)
│   └── portfolio.py          # EDIT: _locked variants + apply_chat_turn + chat read units
├── api/
│   ├── chat.py               # NEW: GET/POST /api/chat
│   ├── schemas.py            # EDIT: ChatRequest
│   ├── errors.py             # EDIT: map LLMUnavailable/LLMFailed/LLMTimeout/ChatBusy
│   ├── deps.py               # EDIT: get_chat_service
│   └── __init__.py           # EDIT: include chat router
├── errors.py                 # EDIT: new domain errors
└── main.py                   # EDIT: lifespan builds the LLM client + ChatService

frontend/
├── lib/api/types.ts, endpoints.ts      # EDIT: ChatMessage types, getChat/postChat
├── lib/chat/chatStore.ts               # NEW: vanilla Zustand store + actions
├── lib/ui/highlightStore.ts            # NEW: per-ticker AI glow (replaces panel-local state)
├── lib/account/actions.ts              # EDIT: resetAccount clears chat
├── features/chat/                      # NEW: ChatPanel, MessageList, Receipt, Composer
├── features/Workstation.tsx            # EDIT: fill the aside; load chat history
└── features/{watchlist,positions,heatmap}/  # EDIT: read highlight store, data-highlight="ai"
```

### Pattern 1: LLM client seam (Mock / LiteLLM / Unavailable), chosen at startup

**What:** One `Protocol` with `async def complete(self, messages: list[dict[str, str]]) -> LLMReply`. Three implementations are chosen once in the lifespan, in this order: `LLM_MOCK` → key present → unavailable (PITFALLS.md: "Check order: `LLM_MOCK` → key present → call").
**When to use:** Always. The mock returns the same `LLMReply` type, so it shares the cap, validate, execute and store path (CHAT-07).

```python
# backend/app/llm/mock.py
"""Deterministic replies for LLM_MOCK=true (PLAN.md §9 LLM Mock Mode)."""

from app.llm.schema import LLMReply, LLMTrade, LLMWatchlistChange

# First matching row wins, case-insensitive substring (PLAN.md §9 table, in table order).
_ROWS: tuple[tuple[str, LLMReply], ...] = (
    ("buy", LLMReply(message="Buying 1 share of AAPL.",
                     trades=[LLMTrade(ticker="AAPL", side="buy", quantity=1)], watchlist_changes=[])),
    ("sell", LLMReply(message="Selling 1 share of AAPL.",
                      trades=[LLMTrade(ticker="AAPL", side="sell", quantity=1)], watchlist_changes=[])),
    ("add", LLMReply(message="Adding PYPL to your watchlist.", trades=[],
                     watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="add")])),
    ("remove", LLMReply(message="Removing PYPL from your watchlist.", trades=[],
                        watchlist_changes=[LLMWatchlistChange(ticker="PYPL", action="remove")])),
)
_DEFAULT = LLMReply(message="This is a mock response.", trades=[], watchlist_changes=[])


class MockLLMClient:
    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        text = messages[-1]["content"].lower()  # the new user message is always last
        return next((reply for word, reply in _ROWS if word in text), _DEFAULT).model_copy(deep=True)
```

The table is quoted from PLAN.md lines 485–491 `[VERIFIED: planning/PLAN.md:485-491]`:
> `| buy | Buying 1 share of AAPL. | Buy 1 AAPL |` · `| sell | Selling 1 share of AAPL. | Sell 1 AAPL (fails if none are held, which tests inline errors) |` · `| add | Adding PYPL to your watchlist. | Add PYPL |` · `| remove | Removing PYPL from your watchlist. | Remove PYPL |` · `| anything else | This is a mock response. | None |`

Plus: "The mock picks the first matching row, case-insensitively, based on the user's message. Its output goes through the same execution path as a real response." (PLAN.md:483)

### Pattern 2: LiteLLM call shape and failure mapping (verified against 1.113.4 source)

```python
# backend/app/llm/litellm_client.py (shape only)
import asyncio, os, logging
from app.errors import LLMFailed, LLMTimeout
from app.llm.schema import LLMReply, response_format

MODEL = "openai/gpt-6-luna"
TIMEOUT_SECONDS = 30.0
HARD_CEILING_SECONDS = 35.0   # outer guard; the 30 s httpx timeout is per phase, not total

class LiteLLMClient:
    def __init__(self, api_key: str, *, completion=None, timeout: float = TIMEOUT_SECONDS) -> None:
        # Both must be set BEFORE the first `import litellm` (Pitfall 5, Pitfall 7).
        os.environ.setdefault("LITELLM_MODE", "PRODUCTION")          # no dotenv.load_dotenv()
        os.environ.setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")  # no remote cost-map fetch
        import litellm  # noqa: PLC0415 (lazy, at startup in the lifespan, never per request)
        self._litellm = litellm
        self._completion = completion or litellm.acompletion
        self._api_key = api_key
        self._timeout = timeout

    async def complete(self, messages: list[dict[str, str]]) -> LLMReply:
        try:
            async with asyncio.timeout(self._timeout + 5):
                resp = await self._completion(
                    model=MODEL,
                    messages=messages,
                    response_format=response_format(),   # hand-built strict dict
                    reasoning_effort="low",
                    timeout=self._timeout,
                    num_retries=0,          # -> max_retries=0 on the OpenAI client
                    api_key=self._api_key,
                    # never: temperature, drop_params, stream, max_tokens (see Pitfalls)
                )
        except (self._litellm.Timeout, TimeoutError) as exc:   # Timeout BEFORE the catch-all
            raise LLMTimeout("The AI assistant took too long to respond") from exc
        except Exception as exc:                                 # every other LiteLLM/OpenAI error
            log.warning("LLM call failed: %s", type(exc).__name__)  # never the message text
            raise LLMFailed("The AI assistant could not respond") from exc
        return parse_reply(resp)   # refusal / finish_reason / content None / JSON / schema -> LLMFailed
```

Facts this relies on, all from the 1.113.4 / openai 3.69.1 wheel source unless marked:
- `litellm.Timeout` is `class Timeout(openai.APITimeoutError)` with `status_code = exception_status_code or 408` `[VERIFIED: litellm/exceptions.py:477-496]`. `openai.APITimeoutError` is `class APITimeoutError(APIConnectionError)` with message `"Request timed out."` `[VERIFIED: openai/_exceptions.py:143-145]`. So `except openai.APIConnectionError` (or LiteLLM's `APIConnectionError` family) placed first would swallow timeouts as 502. Catch `Timeout` first.
- The generic mapper raises `Timeout` when `isinstance(original_exception, httpx.TimeoutException)` or the error string contains `"Request timed out"` / `"The read operation timed out"` `[VERIFIED: litellm/litellm_core_utils/exception_mapping_utils.py:2990-3006]`.
- Every LiteLLM exception class subclasses an `openai.*` error, all under `openai.OpenAIError` `[VERIFIED: litellm/exceptions.py class list]` `[CITED: docs.litellm.ai/docs/exception_mapping]`.
- `num_retries=0` → `max_retries = num_retries` `[VERIFIED: litellm/main.py:6168-6171]`. Without it, LiteLLM's OpenAI handler uses `max_retries = inference_params.pop("max_retries", 2)` `[VERIFIED: litellm/llms/openai/openai.py:852]`, and the OpenAI SDK default is `DEFAULT_MAX_RETRIES = 2` `[VERIFIED: openai/_constants.py:8]`. The wrapper-level retry reads `kwargs.get("num_retries") or litellm.num_retries or None`, so 0 disables it `[VERIFIED: litellm/utils.py:2691]`.
- The async default transport is aiohttp (`disable_aiohttp_transport: bool = False`) `[VERIFIED: litellm/__init__.py:548]`. How an aiohttp-side timeout surfaces (as `httpx.TimeoutException`, which maps to `Timeout`, or as something else) is **not** confirmable from source alone. Hence the outer `asyncio.timeout` plus catching `TimeoutError`.
- `temperature`: for GPT-5/6-family models, a value other than 1 while reasoning is active raises `UnsupportedParamsError` unless `drop_params` `[VERIFIED: litellm/llms/openai/chat/gpt_reasoning_transformation.py:487-505]`. `"gpt-6"` is in `GPT_REASONING_SERIES_MARKERS` `[VERIFIED: same file:132]`.
- `reasoning_effort="low"`: the gpt-6-luna row has no `supports_low_reasoning_effort` key and no `reasoning_effort_levels`, and "a level with no flag at all … is never refused", so `low` is forwarded `[VERIFIED: same file:319-346 docstring and logic]`.
- `response_format` as a Pydantic class → `type_to_response_format_param` → `_pydantic.to_strict_json_schema(response_format)` wrapped as `{"type": "json_schema", "json_schema": {"schema": …, "name": <class name>, "strict": True}}` `[VERIFIED: litellm/llms/base_llm/base_utils.py:508-538]`. A dict is passed through unchanged (apart from `$ref` templating when a `ref_template` is given) `[VERIFIED: same file]`.
- `refusal`: the OpenAI type `ChatCompletionMessage.refusal: Optional[str]` `[VERIFIED: openai/types/chat/chat_completion_message.py:63]`. LiteLLM's `Message` has `refusal: str | None` but deletes the attribute when absent `[VERIFIED: litellm/types/utils.py:1553,1631-1632]`, so read it with `getattr(message, "refusal", None)`.
- `finish_reason` is one of `"stop", "length", "tool_calls", "content_filter", "function_call"` `[VERIFIED: openai/types/chat/chat_completion.py:40]`. Treat anything except `"stop"` as malformed (502).

**What only the live smoke call can confirm** (execution-time `checkpoint:human-verify`, needs the key, costs a few cents):
1. `gpt-6-luna` accepts this strict `json_schema` together with `reasoning_effort="low"` on Chat Completions (the cost map says `supports_response_schema: true`; that is not a live acceptance test).
2. Real latency stays well inside 30 s, including OpenAI's first-request schema processing ("the first request you make with any schema will have additional latency" `[CITED: developers.openai.com/api/docs/guides/structured-outputs]`).
3. Which exception class a real timeout raises through the aiohttp transport. Run once with `timeout=0.5` against the real API; expected `litellm.Timeout`.
4. That `choices[0].message.content` is the JSON string (not `None`) and `refusal` is `None` on a normal turn.

### Pattern 3: Strict schema as one Pydantic source of truth (resolves Open Decision 10)

Keep the LLM-facing models **loose on values and strict on shape**: no `pattern`, `gt` or `maxItems`. Value rules live in `TradeRequest` / `normalize_ticker`, so a bad action becomes one failed result, not a whole-reply 502 (PITFALLS: "An invalid action becomes a per-action `failed` result, never a whole-request 422").

```python
# backend/app/llm/schema.py
class LLMTrade(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float

class LLMWatchlistChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticker: str
    action: Literal["add", "remove"]

class LLMReply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str
    trades: list[LLMTrade]
    watchlist_changes: list[LLMWatchlistChange]

def response_format() -> dict[str, object]:
    return {"type": "json_schema",
            "json_schema": {"name": "finally_reply", "strict": True,
                            "schema": LLMReply.model_json_schema()}}
```

Generated locally with Pydantic 2.14.4 `[VERIFIED: backend/.venv, $TMPDIR schema probe]`: the root and both `$defs` have `"additionalProperties": false`; `"required"` lists every property (`["message", "trades", "watchlist_changes"]`, `["ticker", "side", "quantity"]`, `["ticker", "action"]`); enums are `{"enum": ["buy","sell"], "type": "string"}`; arrays use `{"items": {"$ref": "#/$defs/LLMTrade"}}`; there are no `default` keys and no `allOf`.

**Unit test (required):** walk `response_format()["json_schema"]["schema"]` recursively, including `$defs`, and assert, for every node with `"type": "object"`: `additionalProperties is False` and `set(required) == set(properties)`. Assert no node anywhere has `default`, `allOf`, `not`, `if`, `then`, `else`, `dependentRequired` or `dependentSchemas`, and that the root `type == "object"` with no root `anyOf`. These rules come from the OpenAI guide: "all fields or function parameters must be specified as `required`", "set `additionalProperties: false`", "Root objects must not be `anyOf` and must be an object", unsupported composition "`allOf`, `not`, `dependentRequired`, `dependentSchemas`, `if`, `then`, `else`", "up to 5000 object properties total, with up to 10 levels of nesting" `[CITED: developers.openai.com/api/docs/guides/structured-outputs]`.

### Pattern 4: Execution inside one Portfolio lock (`apply_chat_turn`)

**What:** Split each locked `Portfolio` method into a public wrapper and a `_..._locked` body. Add `apply_chat_turn(...)`, which takes the lock once, runs the watchlist commands, then the trades, in order, each with its own transaction and post-commit sync, then stores both chat rows in one transaction, and returns the stored assistant row.

**Why one lock hold:**
- Reset (which deletes `chat_messages`) cannot land between the actions and their storage. Without this, a reset in that gap leaves a chat history describing trades that reset wiped.
- A manual trade cannot interleave with the AI's sequence, so each result reflects the cash state the previous AI action left.
- `asyncio.Lock` is not reentrant, so calling the public `trade()` from inside the lock would deadlock. Hence the `_locked` variants.
- The hold is short: about 20 worker-thread transactions of a few ms each. The LLM call happens **before** the lock (PITFALLS: "Never hold `BEGIN IMMEDIATE` across the LLM call").

Current code the refactor touches `[VERIFIED: backend/app/services/portfolio.py:172,174,184]`: `self._lock = asyncio.Lock()`, `async def trade(self, ticker: str, side: Side, quantity: Decimal) -> TradeResult:`, `async with self._lock:`. Reset already clears chat: `_RESET_TABLES = ("positions", "trades", "portfolio_snapshots", "chat_messages", "watchlist")` `[VERIFIED: backend/app/services/portfolio.py:108]`.

Per-action rules:
- **Order:** results keep the LLM's order within each list. Watchlist changes run before trades (PLAN.md:460).
- **Caps (CHAT-08):** applied before validation, by position. Items 11+ in each list get `status: "failed"`, `error: "Not executed: at most 10 trades per reply"` (or "… 10 watchlist changes …"). They count even if invalid. Tell the model the limit in the system prompt. Do not encode `maxItems` in the schema, so the model is never silently truncated.
- **Validation (D-3):** `TradeRequest.model_validate({"ticker": t.ticker, "side": t.side, "quantity": t.quantity})`. A `ValidationError` becomes a failed result with a flattened message (reuse the `_flatten` style from `app/api/errors.py`). Watchlist: `normalize_ticker(c.ticker)`; `InvalidTickerError` becomes a failed result.
- **Execution errors:** `TradeRejected` → its message ("Insufficient cash", "Insufficient shares", "No price available for X"). `NotOnWatchlist` (remove of an unwatched ticker) → its message. Any other `Exception` → `log.exception(...)` and `error: "Internal error"`. The remaining actions still run (PLAN.md:461).
- **Result shapes** follow PLAN.md:362-363 verbatim: watchlist `{"ticker", "action", "status", "error"}`; trade `{"ticker", "side", "quantity", "price", "status", "error"}`. On success, `price` is the fill (`float(result.price)`); on failure it is `null`. For an invalid ticker, echo the stripped, uppercased raw string, truncated to about 12 characters.
- **Watchlist add before a trade on the same ticker:** `_add_locked` runs `sync_priced_tickers` after its commit, and the simulator writes a price synchronously in `add_ticker` (`self._write(ticker, self._sim.add(ticker))  # PLAN.md: priced immediately` `[VERIFIED: backend/app/market/simulator.py:143-145]`), so "add PYPL and buy 5" fills in one reply. With Massive, the trade fails with "No price available for PYPL" (expected, PLAN §6).
- **Storage:** one `transaction()` inserting the user row (`actions` NULL) and the assistant row (`actions` = `json.dumps({"watchlist_changes": [...], "trades": [...]}, allow_nan=False)`), both with the same `utc_now_iso()`. Return the assistant row as `{"role", "content", "actions" (dict), "created_at"}`. The assistant `actions` is always an object, with empty arrays when there were no actions.

Schema to write against `[VERIFIED: backend/app/database/schema.sql:45-52]`:
```sql
CREATE TABLE IF NOT EXISTS chat_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL DEFAULT 'default',
    role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content    TEXT NOT NULL,
    actions    TEXT,
    created_at TEXT NOT NULL
);
```
No schema change is needed. `created_at` has one-second resolution, so always `ORDER BY id`.

### Pattern 5: ChatService and routes

```python
# backend/app/services/chat.py (shape)
class ChatService:
    def __init__(self, portfolio: Portfolio, client: LLMClient) -> None:
        self._portfolio, self._client = portfolio, client
        self._busy = False                       # single loop: check-and-set has no await between

    async def send(self, text: str) -> dict[str, object]:
        if self._busy:
            raise ChatBusy("Another message is still being processed. Try again in a moment.")
        self._busy = True
        try:
            self._client.ensure_available()      # Unavailable -> LLMUnavailable (503)
            view = await self._portfolio.get_portfolio()
            watch = await self._portfolio.get_watchlist()
            history = await self._portfolio.recent_chat(limit=20)   # DESC LIMIT 20, reversed
            reply = await self._client.complete(build_messages(view, watch, history, text))
            plan = plan_actions(reply)           # caps + validation, pure
            return await self._portfolio.apply_chat_turn(text, reply.message, plan)
        finally:
            self._busy = False
```

Routes (`app/api/chat.py`): `GET /api/chat` → `{"messages": [...]}` oldest first (no origin guard: read-only). `POST /api/chat` with `dependencies=[Depends(require_same_origin)]`. The deps docstring already commits to this: "Every state-changing route declares it, including the Phase 3 chat POST." `[VERIFIED: backend/app/api/deps.py:6-7]`

`ChatRequest`: `model_config = ConfigDict(extra="forbid")`, `message: str` stripped, 1..2000 characters (cap `[ASSUMED]`), giving a 422 through the existing flattening handler.

Error mapping in `app/api/errors.py` (new domain errors in `app/errors.py`): `LLMUnavailable` → 503, `LLMFailed` → 502, `LLMTimeout` → 504, `ChatBusy` → 409 (409 is `[ASSUMED]`; PLAN.md's table has no row for it, and the CHAT-09 deviation is approved but names no code). Existing pattern: `@app.exception_handler(TradeRejected) … return _detail(400, str(exc))` `[VERIFIED: backend/app/api/errors.py:63-65]`.

Suggested `detail` strings (for the UI-SPEC to confirm; never include exception text):
- 503: "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. Everything else works without it."
- 502: "The AI assistant couldn't respond. Nothing was executed. Try again."
- 504: "The AI assistant took too long to respond. Nothing was executed. Try again."
- 409: "Another message is still being processed. Try again in a moment."

Lifespan (`app/main.py`): after `Portfolio(...)`, add `app.state.chat = ChatService(portfolio, create_llm_client())`. `create_llm_client()` reads `LLM_MOCK` (`.strip().lower() == "true"`) and `OPENAI_API_KEY` (non-blank) once. Constructing `LiteLLMClient` imports litellm at startup, which blocks before any client connects, never on the loop mid-stream (Pitfall 8).

### Pattern 6: Prompt construction (CHAT-03)

- `messages[0]`: system. "You are FinAlly, an AI trading assistant", plus the PLAN.md:466-474 bullets verbatim in spirit, plus the guard-rail facts: at most 10 trades and 10 watchlist changes per reply; quantities > 0 with at most 4 decimals; tickers are 1–5 letters with an optional `.X` class; market orders fill at the current price; describe trades as *submitted*.
- `messages[1]`: system, "Current portfolio (JSON):", a compact JSON of `cash_balance`, `total_value`, `unrealized_pnl`, positions (ticker, quantity, avg_cost, current_price, unrealized_pnl, unrealized_pnl_percent) and watchlist (ticker, price, change % from `reference_price`). Note that `null` means no price yet.
- History: `SELECT role, content, actions FROM chat_messages WHERE user_id=? ORDER BY id DESC LIMIT 20`, then reverse. Render an assistant row as `content + "\n\nAction results: " + one compact line per action` (e.g. `buy 10 NVDA executed at $812.40; sell 1 AAPL failed: Insufficient shares`) so the model sees failures (PLAN.md:462).
- Last: `{"role": "user", "content": text}`. The mock reads only this message.
- Never log the messages list.

### Anti-Patterns to Avoid

- **Chat executor with its own SQL**, or calling `source.add_ticker/remove_ticker` directly: bypasses the lock and the priced-set sync (PITFALLS Pitfall 3). Everything goes through `Portfolio`.
- **Calling public `Portfolio.trade()` inside `apply_chat_turn`:** deadlock (non-reentrant `asyncio.Lock`).
- **Validating values in `LLMReply`** (`pattern`, `gt`, `AfterValidator(normalize_ticker)`): one bad ticker turns the whole reply into a 502, and "add PYPL, buy AAPL, buy ZZZZZZ" loses the good actions.
- **`litellm.drop_params = True`** or `LITELLM_DROP_PARAMS` in the env. The global flag wins over a per-call `drop_params=False` (`drops_unsupported_params = normalized_drop_params is True or litellm.drop_params is True` `[VERIFIED: litellm/utils.py:4975]`). `LITELLM_DROP_PARAMS` is read from the environment at import `[VERIFIED: litellm/__init__.py:239; core_helpers.py:426]`.
- **Rendering LLM text as HTML or markdown with raw HTML:** plain React text with `whitespace-pre-wrap`.
- **Optimistic portfolio updates from chat:** forbidden (REQUIREMENTS Out of Scope). Wait for the response, then refetch.

## Frontend Integration Points (for the Phase 3 UI-SPEC and the planner)

### Existing hooks to reuse `[VERIFIED: files Read this session]`

- `accountStore.ts:74-98`: `export function refreshPortfolio()`, `refreshWatchlist()`, `refreshHistory()`, `export async function loadAll(): Promise<void>` ("Load all three resources in parallel. Never throws."), `setPortfolio(p)`. Overlapping refreshes are already latest-wins.
- `actions.ts:22-23`: `/** The mutation's response and the tickers it changed (for highlighting them in the UI). */ export type ActionResult<T> = { result: T; changedTickers: string[] };`. `resetAccount()` at `actions.ts:71-76` is where chat clearing goes.
- `Workstation.tsx:91-96`: `<aside data-slot="chat" data-testid="chat-slot" aria-label="AI assistant" className="empty:hidden" />` inside a grid whose third column is `auto`.
- `globals.css:92-99, 168-170`: `@keyframes highlight-accent { from { box-shadow: var(--glow-selected); } … }` and `/* Accent glow on a newly added or duplicate watchlist row (and Phase 3's "AI did this"). */ @utility highlight-accent { animation: highlight-accent var(--motion-highlight) ease-out; }`. The reduced-motion variant exists (`.highlight-accent { animation: highlight-static … steps(1, end); }`).
- `02-UI-SPEC.md:423`: "Phase 3 reserves a `data-highlight="ai"` attribute on watchlist rows, position rows and heatmap tiles for the accent glow."
- `02-UI-SPEC.md:430-435` (Phase 3 Reservations): "360px expanded / 48px rail collapsed on desktop, overlay drawer below 1280px"; "Send: `submit` purple Button; disabled while a request is pending (CHATUI-02)"; "Receipts: `ChangeChip`-style rows using `--color-up` / `--color-down` with `Check` / `X` icons and text status (never color alone)"; "503 notice and failed-message retry use `PanelState` and `text` Button patterns".
- The `WatchlistPanel` glow today is **panel-local React state** (`const [highlight, setHighlight] = useState<Highlight | null>(null);` at `WatchlistPanel.tsx:59`), with remove-reflow-add restart in `WatchlistRow.tsx:56-63` and `const HIGHLIGHT = "highlight-accent";` at `WatchlistRow.tsx:21`. The chat cannot reach it, so a shared store is needed.

### Types (`lib/api/types.ts`), mirroring PLAN.md:356-366 verbatim

```ts
export type ActionStatus = "executed" | "failed";
export type TradeAction = { ticker: string; side: Side; quantity: number; price: number | null; status: ActionStatus; error: string | null };
export type WatchlistAction = { ticker: string; action: "add" | "remove"; status: ActionStatus; error: string | null };
export type ChatActions = { watchlist_changes: WatchlistAction[]; trades: TradeAction[] };
export type ChatMessage = { role: "user" | "assistant"; content: string; actions: ChatActions | null; created_at: string };
```
Endpoints: `getChat(): Promise<ChatMessage[]>` (unwrap `{messages}`), `postChat(message: string): Promise<ChatMessage>`.

### Chat store (`lib/chat/chatStore.ts`, vanilla Zustand like `toastStore`/`selectionStore`)

- State: `items: Array<{ id: string; message: ChatMessage; status: "sent" | "pending" | "failed"; error?: string }>`, `history: "idle" | "loading" | "ready" | "error"`, `pending: boolean`, `unavailable: string | null` (the 503 detail, persists for the session), `generation: number`.
- `loadChatHistory()`: called from `Workstation` in its own effect, separate from `loadAll` so a chat failure never blocks other panels.
- `sendChat(text)`: synchronous in-flight guard (like `ResetDialog`'s `inFlight` ref), push a local user item `pending`, `postChat`. On 200: mark the user item `sent`, append the assistant message. If any action has `status === "executed"`: `await loadAll()`, then `highlightTickers(executedTickers)`. On `ApiError`: mark the user item `failed` with `err.detail`; on 503 also set `unavailable`. Retry = remove the failed item and `sendChat(sameText)`.
- `clearChat()`: empty items, bump `generation`. A response whose generation is stale is dropped (reset while a chat is in flight). Call it from `resetAccount()` after `postReset()` succeeds.
- `apiFetch` has no timeout. Recommend `AbortSignal.timeout(45_000)` on `postChat` only; `apiFetch` already turns a rejected fetch into `ApiError(0, NETWORK_ERROR)`.

### Highlight store (`lib/ui/highlightStore.ts`, new)

- `highlightTickers(tickers: string[], source: "ai" | "user")` sets `{ seq, until: now + 1500, source }` per ticker. `useHighlight(ticker)` is a narrow per-ticker selector, so a glow re-renders only that row or tile.
- Components render `data-highlight="ai"` while active and apply `highlight-accent` with the existing remove-reflow-add restart keyed on `seq`. Store `until`, so a component that mounts late (a new position row after the refetch, or a heatmap tile after its ~1 Hz throttle) still shows the remaining glow instead of missing it.
- Migrate `WatchlistPanel`'s local duplicate-add highlight onto the same store (`source: "user"`), or keep both; the UI-SPEC decides. Tickers to highlight: tickers of executed trades and executed watchlist **adds**. Removed tickers glow only where they still render (a held ticker's position row).

### Layout and other notes for the UI-SPEC

- Desktop ≥ 1280 px: the aside becomes a grid column of 360 px or a 48 px rail. Below 1280 px: a fixed overlay drawer (it must not take grid width) toggled from a **header button**. STATE.md already records "tablet header overflows at 768–900 px (Reset off-screen)"; adding a button makes that worse, so the UI-SPEC must place it.
- Collapse state lives in `localStorage`. The static export prerenders HTML, so read `localStorage` after mount (or `useSyncExternalStore` with a server snapshot) to avoid a hydration mismatch.
- Composer: if Enter sends (Shift+Enter for a newline), guard IME composition (`e.nativeEvent.isComposing`). Trade-bar Enter-to-submit is out of scope; for chat it is a UI-SPEC call.
- Message list: `role="log"` / polite live region for assistant replies; auto-scroll to the bottom only when the user is already near the bottom.
- The chat panel must subscribe to no price state (PITFALLS: "the chat panel subscribes to nothing price-related").
- **Proposed test ids (Phase 4 E2E depends on these):** `chat-panel`, `chat-toggle` (header, below xl), `chat-collapse`, `chat-input`, `chat-send`, `chat-loading`, `chat-message` (with `data-role="user|assistant"` and `data-status="sent|pending|failed"`), `chat-receipt` (with `data-kind="trade|watchlist"`, `data-status="executed|failed"`, `data-ticker`), `chat-retry`, `chat-unavailable`, `chat-error`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Strict JSON schema text | A hand-typed schema dict | `LLMReply.model_json_schema()` plus the strict-rules test | One source of truth for both parsing and the schema sent |
| Parsing the reply | `json.loads` plus manual key checks | `LLMReply.model_validate_json(content)` | `extra="forbid"`; types and enums checked; one `ValidationError` → 502 |
| Trade and ticker rules for AI actions | New checks in the chat service | `TradeRequest.model_validate`, `normalize_ticker`, `Portfolio` (`TradeRejected`) | One rulebook (CHAT-04, D-3) |
| Retries and backoff | Any retry loop | None: `num_retries=0`, and the user retries | PLAN/CHAT-02: no retries; the 504 contract |
| Mocking LiteLLM in tests | `respx`/HTTP stubs | Inject `completion=` into `LiteLLMClient`; app tests swap the `LLMClient` | No network, no litellm internals in tests |
| Error body format | Per-route JSON | Raise domain errors, map in `app/api/errors.py` | FOUND-01 |
| Concurrent refetch races | New fetch orchestration | `accountStore` latest-wins `refresh*()` / `loadAll()` | Already handles overlapping refreshes |

**Key insight:** almost everything hard here (money rules, transactions, priced-set sync, error format, store races) already exists. Phase 3's risk is bypassing it, not missing it.

## Common Pitfalls

### Pitfall 1: Timeout reported as 502
**What goes wrong:** `except openai.APIConnectionError` (or a broad `OpenAIError`) placed before the timeout branch catches `litellm.Timeout`, because `Timeout ⊂ APITimeoutError ⊂ APIConnectionError`.
**How to avoid:** catch `litellm.Timeout` and `TimeoutError` first. Unit-test with a fake completion that raises `litellm.Timeout(message="t", model="m", llm_provider="openai")` → 504, and one raising `litellm.APIConnectionError`/`RateLimitError` → 502.
**Warning signs:** the 504 test never written; a single `except Exception` around the call.

### Pitfall 2: Hidden retries blow past the 30 s contract
**What goes wrong:** without `num_retries=0`, LiteLLM's OpenAI handler retries twice (`pop("max_retries", 2)`), so a timeout can take about 90 s.
**How to avoid:** `num_retries=0`, plus the outer `asyncio.timeout(35)`. Unit-test that the call kwargs contain `num_retries == 0`, `timeout == 30` and `reasoning_effort == "low"`, and no `temperature`.

### Pitfall 3: Something executes or is stored on failure
**How to avoid:** the only writes happen in `apply_chat_turn`, which runs only after a parsed `LLMReply`. Tests: for 502, 504 and 503, assert `chat_messages`, `trades` and `watchlist` are unchanged.

### Pitfall 4: `temperature` or `drop_params` sneak in
**What goes wrong:** `temperature=0.2` raises `UnsupportedParamsError` (400 → 502 on every call); a global `drop_params` can silently strip parameters.
**How to avoid:** never pass `temperature`; grep for `drop_params` in verification; never set `LITELLM_DROP_PARAMS`.

### Pitfall 5: `import litellm` loads the repo `.env` (real API key) into the process
**What goes wrong:** `litellm/__init__.py` calls `_apply_process_defaults()` at import, which runs `if os.getenv("LITELLM_MODE", "DEV") == "DEV": dotenv.load_dotenv(override=…)` `[VERIFIED: litellm/_process_defaults.py:15-24; litellm/__init__.py:3-5]`. In a local checkout the venv lives in `backend/.venv`, so dotenv's upward search from site-packages can reach the repo-root `.env` holding the real `OPENAI_API_KEY` (and `LLM_MOCK`). Inside pytest, any test that imports `app.llm.litellm_client` could inject the real key into `os.environ` for the rest of the session. A "no key → 503" test would then pass or fail by accident, and a test could make a **live, billed call**. (The exact search path is python-dotenv `find_dotenv()` behavior: `[ASSUMED]`, but the `load_dotenv()` call itself is verified.)
**How to avoid:** `os.environ.setdefault("LITELLM_MODE", "PRODUCTION")` before the lazy import (`LITELLM_MODE` has no other use in the SDK: `litellm_mode = os.getenv("LITELLM_MODE", "DEV")` is its only other reference `[VERIFIED: litellm/__init__.py:89]`). Also set it in `backend/tests/conftest.py` (session-wide), make every chat fixture `monkeypatch.delenv("OPENAI_API_KEY")` and set `LLM_MOCK` explicitly, and have Phase 4 add `ENV LITELLM_MODE=PRODUCTION`.
**Warning signs:** chat tests behave differently on a machine with `.env` present.

### Pitfall 6: Runaway or hallucinated actions
**How to avoid:** caps before execution (CHAT-08), `TradeRequest` per trade (`MAX_QUANTITY = 1_000_000_000` `[VERIFIED: backend/app/services/trading.py:27]`), `normalize_ticker` per ticker, and the single-flight guard. Tests: 15 trades → 10 attempted + 5 "Not executed"; ticker `"apple inc"` → failed; quantity `0.12345` → failed "Quantity can have at most 4 decimal places"; quantity `-1` → failed.

### Pitfall 7: Remote cost-map fetch at import
**What goes wrong:** LiteLLM fetches its model cost map from a URL unless `LITELLM_LOCAL_MODEL_COST_MAP` is `"true"` (`local_only=os.getenv("LITELLM_LOCAL_MODEL_COST_MAP", "").lower() == "true"` `[VERIFIED: litellm/litellm_core_utils/get_model_cost_map.py:88]`). In a sandbox or offline container this adds startup delay. `LITELLM_OFFLINE_MODE=true` also exists `[VERIFIED: litellm/litellm_core_utils/offline_mode.py:4-7]`.
**How to avoid:** `setdefault("LITELLM_LOCAL_MODEL_COST_MAP", "True")` before import; Phase 4 adds it as `ENV`.

### Pitfall 8: First chat freezes the SSE stream
**What goes wrong:** a lazy `import litellm` on the first request blocks the event loop while a large package imports (a stall of over a second is `[ASSUMED]`; the package has 4,664 files plus a native extension). Prices freeze mid-demo.
**How to avoid:** import at lifespan startup (in the `LiteLLMClient` constructor), never per request. Mock mode never imports it. Add the regression test PITFALLS asks for: a slow fake client (`await asyncio.sleep(1)`) while reading `/api/stream/prices` via `tests/asgi.py read_stream`; assert at least 2 events arrive during the call.

### Pitfall 9: History sent newest-first, or action results invisible
**How to avoid:** `ORDER BY id DESC LIMIT 20`, then reverse; render action results into the assistant content (Pattern 6). Test: 25 stored rows → the prompt holds rows 6–25 in order.

### Pitfall 10: Next.js dev proxy cuts chat at 30 s
**What goes wrong:** in `next dev`, `/api/*` goes through rewrites (`next.config.ts:24-32`), and Next's proxy uses `proxyTimeout: proxyTimeout === null ? undefined : proxyTimeout || 30000` `[VERIFIED: frontend/node_modules/next/dist/server/lib/router-utils/proxy-request.js:41]`. A slow LLM call is cut at about 30 s with a non-JSON error, before the backend's own 504, so the UI shows NETWORK_ERROR instead of the 504 copy.
**How to avoid:** in the dev branch of `next.config.ts`, add `experimental: { proxyTimeout: 60_000 }` (key read from `config-shared.js:238,380`). Dev-only; production is same-origin with no proxy.

### Pitfall 11: Double execution from a double submit
**How to avoid:** the server guard rejects with 409, the store's synchronous guard blocks a second send, and Send is disabled while pending. Test: two concurrent `POST /api/chat` with a slow fake client → one 200, one 409, one trade.

### Pitfall 12: The "AI did this" glow does nothing on heatmap tiles
**What goes wrong:** the existing `highlight-accent` animates `box-shadow` (`globals.css:92-99`), which has no effect on SVG elements. Heatmap tiles are SVG `<g data-testid={`heatmap-tile-${name}`}>` inside Recharts' `<svg>` `[VERIFIED: frontend/features/heatmap/Heatmap.tsx:228-229]`. Position rows are `<tr>`; `box-shadow` on table rows renders inconsistently across browsers `[ASSUMED]` (the existing `glow-selected` on `<tr>` suggests it was accepted in Phase 2).
**How to avoid:** the UI-SPEC defines an SVG variant (an overlay `<rect>` with `stroke: #ecad0a` animating `stroke-opacity`, or `filter: drop-shadow` on the `<g>`), plus a reduced-motion static variant. Verify visually in the browser, not only in jsdom.

### Pitfall 13: Reset while a chat is in flight
**What goes wrong:** the reply lands after reset and re-populates the cleared panel, or the UI and server disagree.
**How to avoid:** the server is atomic (the `apply_chat_turn` lock means the turn lands wholly before or wholly after the reset). The client drops stale-generation responses, and the history refetch on the next page load is authoritative.

### Pitfall 14: NaN or non-JSON values in stored actions
**How to avoid:** `json.dumps(actions, allow_nan=False)`. Echo `quantity` only if finite, else `null` (strict outputs cannot emit NaN, but the mock and tests can construct anything).

## Code Examples

### Strict-rules test (backend/tests/llm/test_schema.py)
```python
FORBIDDEN = {"default", "allOf", "not", "if", "then", "else", "dependentRequired", "dependentSchemas"}

def _walk(node):
    if isinstance(node, dict):
        yield node
        for v in node.values():
            yield from _walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from _walk(v)

def test_reply_schema_meets_openai_strict_rules():
    fmt = response_format()
    assert fmt["type"] == "json_schema" and fmt["json_schema"]["strict"] is True
    schema = fmt["json_schema"]["schema"]
    assert schema["type"] == "object" and "anyOf" not in schema
    for node in _walk(schema):
        assert not FORBIDDEN & node.keys()
        if node.get("type") == "object":
            assert node["additionalProperties"] is False
            assert set(node["required"]) == set(node["properties"])
```

### Fake completion for LiteLLMClient tests (no network)
```python
def fake_completion(content='{"message":"ok","trades":[],"watchlist_changes":[]}',
                    finish_reason="stop", refusal=None, raises=None):
    calls = []
    async def _call(**kwargs):
        calls.append(kwargs)
        if raises: raise raises
        msg = SimpleNamespace(content=content, refusal=refusal)
        return SimpleNamespace(choices=[SimpleNamespace(message=msg, finish_reason=finish_reason)])
    return _call, calls
```
LiteLLM also ships `mock_response=` and `mock_timeout=True` (the latter sleeps for `timeout` and raises `litellm.Timeout("This is a mock timeout error", …)`) `[VERIFIED: litellm/main.py:1197-1218]`. These are usable for one optional end-to-end test of the real `acompletion` path without network; pass `timeout=0.01`.

### Real-model smoke (execution task, `checkpoint:human-verify`)
A pytest marked `@pytest.mark.live_llm`, skipped unless `FINALLY_LIVE_LLM=1` and `OPENAI_API_KEY` are set, or a `uv run python -m app.llm.smoke` script. It sends one "What's in my portfolio?" turn through `LiteLLMClient` and records the latency, `finish_reason` and parsed `LLMReply`, then runs one `timeout=0.5` call and records the exception class. A human runs it once with the real key and pastes the output into the SUMMARY.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `response_format={"type": "json_object"}` | `json_schema` with `strict: true` | OpenAI Structured Outputs | Guaranteed shape; arrays must be required (PLAN.md:450) |
| `temperature` on reasoning models | Omit; `reasoning_effort` only (temperature only with `"none"`) | GPT-5/6 family | `UnsupportedParamsError` otherwise |
| Floating `litellm>=…` | Exact pin + lock hashes + `--frozen` | After the 2026 compromises | Supply-chain hygiene |

**Deprecated/outdated:** sync `litellm.completion` in async routes; `litellm.set_verbose` / `_turn_on_debug` (logs prompts; never enable).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `gpt-6-luna` accepts the strict schema with `reasoning_effort="low"` on Chat Completions | Pattern 2 | Every real call 502s; the smoke test catches it. Fallback: try the class-based `response_format`, or check the schema name or keywords |
| A2 | A real timeout through the aiohttp transport surfaces as `litellm.Timeout` | Pattern 2 | Would surface as 502 instead of 504; the outer `asyncio.timeout` + `TimeoutError` catch still gives 504 at 35 s |
| A3 | 409 is the right status for a concurrent chat (CHAT-09) | Pattern 5 | Contract detail; E2E does not depend on it. Alternative: 429 |
| A4 | Message cap of 2000 characters → 422 | Pattern 5 | Too small or large; cosmetic |
| A5 | dotenv's upward search from `backend/.venv/.../site-packages/litellm` reaches the repo-root `.env` | Pitfall 5 | If not, the mitigation is harmless anyway |
| A6 | `import litellm` takes over a second | Pitfall 8 | If fast, startup import is still correct |
| A7 | `box-shadow` on `<tr>` renders inconsistently | Pitfall 12 | Visual only; verify in the browser |
| A8 | `GET /api/chat` returns all history uncapped | Open Questions | Unbounded growth until reset; fine for single-user v1 |
| A9 | `AbortSignal.timeout(45_000)` on `postChat` | Frontend chat store | A hung request would otherwise leave Send disabled forever |

## Open Questions (RESOLVED)

1. **Cap `GET /api/chat`?** — RESOLVED: no cap (contract-exact, Assumption A8 accepted). Plan 03-01's `Portfolio.chat_history()` returns every row oldest first by id; reset empties it.
   - What we know: PLAN.md says "Conversation history, oldest first"; reset clears it.
   - What's unclear: whether unbounded history is acceptable.
   - Recommendation: no cap in v1 (contract-exact); revisit only if it proves slow.
2. **Should a 503 be detectable before the first send?** — RESOLVED: no. No endpoint field is added (PLAN.md shapes stay exact). The persistent notice appears after the first 503 and latches until reload (03-UI-SPEC "Unavailable notice"; plan 03-05 store latch, plan 03-06 notice). Before the first 503 the panel looks normal.
   - What we know: there is no endpoint field for it, and adding one changes a PLAN shape.
   - Recommendation: show the persistent notice after the first 503 (CHATUI-04 allows this). The UI-SPEC may add an empty-state hint.
3. **`max_completion_tokens`?** — RESOLVED: not set. Plan 03-09 asserts the LiteLLM kwargs carry neither `max_tokens` nor `max_completion_tokens`; the 30 s timeout bounds runaway output, and the real-model smoke run records `usage`.
   - What we know: reasoning tokens count against it; too low gives `finish_reason="length"` → 502.
   - Recommendation: don't set it. The 30 s timeout bounds runaway output; record `usage` in the smoke test.
4. **Run `/gsd-ai-integration-phase` (AI-SPEC) before planning?** — RESOLVED (user decision, 2026-12-15): before planning, the user was offered `/gsd-ai-integration-phase` and chose to plan now without an AI-SPEC. No AI-SPEC or eval suite is part of this phase. Prompt behavior (add an unwatched ticker before trading it, describe trades as "submitted", trade only on request or agreement) is written into `SYSTEM_PROMPT` and tracked as judgment-verified prohibitions in plan 03-04; the real model is checked by the human smoke run and browser walkthrough in plan 03-09.
   - Original question: `workflow.ai_integration_phase` is `true` in `.planning/config.json`. This research covers the integration contract. An AI-SPEC would add prompt-quality and eval criteria (does the model add an unwatched ticker before trading it, does it describe trades as "submitted"), which this research does not define.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| uv | dependency add, tests | ✓ | 0.12.15 | — |
| Python (backend venv) | tests | ✓ | 3.14.2 local (image is 3.12) | Run the suite on 3.12 too (SUMMARY gap) |
| Node / npm (frontend) | Vitest, build | ✓ (Phase 2 built and tested) | — | — |
| PyPI + files.pythonhosted.org | `uv add litellm` | ✓ (reached this session) | — | — |
| `OPENAI_API_KEY` | real-model smoke only | present in `.env` per CLAUDE.md (not read) | — | Mock mode for everything else; the smoke test is a human checkpoint |
| api.openai.com | real-model smoke | not probed (no live calls in research) | — | Human runs the smoke test |

**Missing dependencies with no fallback:** none for the build. The live smoke call needs a human with the key.

## Security Domain

`security_enforcement: true`, ASVS level 1, block on high.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No login (PLAN.md); loopback-only publishing (Phase 4) |
| V3 Session Management | no | — |
| V4 Access Control | yes | `require_same_origin` on `POST /api/chat` (the existing D-01 guard) |
| V5 Input Validation | yes | `ChatRequest` (extra forbid, length cap); `LLMReply` strict parse; per-action `TradeRequest` / `normalize_ticker`; action caps |
| V6 Cryptography | no | — |
| V7 Errors and Logging | yes | Generic `detail` strings; log the exception class only; never log prompts, messages or `OPENAI_API_KEY`; never enable LiteLLM verbose logging |
| V14 Configuration / dependencies | yes | Exact pin `litellm==1.113.4`, lock hashes, `--frozen` (Phase 4), `LITELLM_MODE=PRODUCTION`, `LITELLM_LOCAL_MODEL_COST_MAP=True` |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Cross-site POST to `/api/chat` spends credit and trades | Spoofing / Elevation | Same-origin guard (403), loopback bind |
| Model hallucinates huge or many trades | Tampering | `TradeRequest` bounds, ≤10/≤10 caps, cash/share checks in `Portfolio` |
| Double submit executes twice | Tampering | Server single-flight (409) + client lockout |
| XSS via model text echoing user input | Tampering | React text only, no `dangerouslySetInnerHTML`, no raw-HTML markdown |
| API key leak via logs or error bodies | Information disclosure | Generic details; no prompt logging; LiteLLM debug off |
| Compromised LiteLLM release | Elevation (code execution at startup) | Exact reviewed pin, hash-locked, human-verify checkpoint, RECORD scanned for `.pth`/`sitecustomize` |
| Credit exhaustion / DoS | Denial of service | Single-flight, 30 s timeout, message cap, loopback only |
| Prompt injection | Tampering | Only the local user's own text and the model's own history enter the prompt (tickers are regex-validated); all actions go through the same rules as manual trades |

## Suggested Plan Decomposition (for the planner)

1. **Backend chat core, mock only (no new deps):** errors, `app/llm/{schema,client,mock,prompt}`, the strict-schema test, `Portfolio` `_locked` refactor + `apply_chat_turn` + chat read units (also fix the D-3 `Portfolio.trade` docstring from STATE.md Pending Todos), `ChatService`, routes, error mapping, lifespan wiring. Tests: mock table, order and independence, caps, validation failures, nothing stored on 502/503/504, 409 concurrency, history last-20 order, SSE-during-slow-LLM, reset clears chat, same-origin 403.
2. **Frontend data layer (parallel with 1, mocked fetch):** types, endpoints, chat store, highlight store, `resetAccount` clearing chat, Vitest.
3. **Chat UI (after the UI-SPEC):** panel, receipts, composer, retry, 503 notice, layout (rail and drawer), header toggle, `data-highlight="ai"` on rows and tiles (with the SVG variant), dev `proxyTimeout`.
4. **LiteLLM (last):** `checkpoint:human-verify` supply-chain review → `uv add litellm==1.113.4` → `LiteLLMClient` with the fake-completion tests (kwargs, timeout → 504, errors → 502, refusal, length, bad JSON) → `checkpoint:human-verify` real-model smoke with the key.
5. **Phase gate:** full backend + frontend suites, ruff, the built export served by FastAPI with `LLM_MOCK=true`, manual "buy 1" walkthrough.

## Sources

### Primary (HIGH confidence)
- Repo files Read this session: `planning/PLAN.md:354-366, 412-491`; `backend/app/database/schema.sql:45-52`; `backend/app/errors.py`; `backend/app/api/schemas.py`; `backend/app/services/trading.py:15-28`; `backend/app/api/deps.py:1-10`; `backend/app/services/portfolio.py:105-194`; `frontend/lib/account/accountStore.ts:74-98`; `frontend/lib/account/actions.ts:20-76`; `frontend/features/Workstation.tsx:88-97`; `frontend/app/globals.css:90-99,166-170`; `frontend/next.config.ts:24-32`; `.planning/phases/02-trading-workstation-ui/02-UI-SPEC.md:417-436`. Also read via shell: `app/main.py`, `app/api/errors.py`, `app/services/valuation.py`, `app/market/simulator.py`, tests fixtures, `WatchlistPanel.tsx`, `WatchlistRow.tsx`, `PositionsTable.tsx`, `Heatmap.tsx`, `ResetDialog.tsx`, stores.
- LiteLLM 1.113.4 wheel source (sha256 verified against PyPI): `exceptions.py`, `main.py`, `utils.py`, `llms/base_llm/base_utils.py`, `llms/openai/chat/gpt_reasoning_transformation.py`, `llms/openai/openai.py`, `litellm_core_utils/exception_mapping_utils.py`, `_process_defaults.py`, `__init__.py`, `get_model_cost_map.py`, `model_prices_and_context_window_backup.json`.
- openai 3.69.1 wheel source: `lib/_pydantic.py`, `_exceptions.py`, `_constants.py`, `_base_client.py`, `types/chat/*`.
- `uv lock` resolution probe on a scratch copy; Pydantic schema probe in the backend venv.
- `frontend/node_modules/next/dist/server/lib/router-utils/proxy-request.js` (Next 16.5.1).

### Secondary (MEDIUM confidence)
- Context7 `/websites/litellm_ai`: json_schema `response_format` usage; exception mapping table (Timeout 408 ⊂ `openai.APITimeoutError`).
- OpenAI Structured Outputs guide (developers.openai.com/api/docs/guides/structured-outputs): strict-mode rules, limits, first-schema latency.
- LiteLLM security posts (March 2026, Oct 21 2026).
- PyPI JSON API for litellm and openai.

### Tertiary (LOW confidence)
- LiteLLM GPT-6 notes (docs.litellm.ai/blog/gpt_6_sol_luna): silent on structured outputs, timeouts and retries; used only for the model string and the reasoning/temperature rule.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. The exact version resolved against the real lock; wheel inspected.
- Architecture: HIGH. Built on code read this session; the lock-hold design follows existing `Portfolio` patterns.
- LiteLLM mechanics: HIGH from source for parameters, retries, exception classes and schema conversion; MEDIUM for live model behavior (A1, A2).
- Pitfalls: HIGH for 1–7, 9–11 and 14 (source-verified); MEDIUM for 8, 12 and 13.

**Research date:** 2026-12-15
**Valid until:** 2026-12-22 for the LiteLLM version and advisories (fast-moving; a release ships most days); 30 days for the architecture.

**Note:** the research-store cache write (`gsd-tools query research-store put`) failed with `EPERM` on `~/.gsd/research-cache` (outside the sandbox's writable paths), so the digests were not cached. This does not affect this document.
