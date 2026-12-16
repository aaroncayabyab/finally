---
phase: "03"
slug: "ai-trading-copilot"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-16"
---

# Phase 03 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Register authored at plan time across 03-01 … 03-09; verified by gsd-security-auditor (ASVS L1, block_on: high). File:line evidence for every row is in the audit report summarized below.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Browser → `POST /api/chat` | Untrusted free text from the user (or a foreign page) enters the backend; same-origin relative request, possibly retried or timed out | User message (≤ 2000 chars) |
| Concurrent clients → ChatService | Two tabs or a double click can overlap requests | Chat turns, trades |
| Stored history → prompt | Past user text and model replies re-enter the next prompt | Chat history (local user's own data) |
| Backend → OpenAI API | The prompt and the API key leave the machine | Portfolio, chat history, `OPENAI_API_KEY` (secret) |
| OpenAI → backend / LLM reply → executor | Untrusted structured output chooses trades and watchlist changes, held to the manual-trade rules | Trades, watchlist changes, message text |
| Backend → browser / DOM | Assistant text, echoed user text and action errors render in the panel | Untrusted text |
| Backend → logs | Chat text, prompts and keys must not reach log output | Secrets, user content |
| Repo `.env` → process | A real key sits next to the code | `OPENAI_API_KEY` |
| PyPI → `backend/uv.lock` and `.venv` | Third-party code (LiteLLM, openai and ~44 more) enters the backend and runs at startup | Executable code |
| Chat replies → highlight store / glow and toasts | Server action results decide which surfaces glow and what the toast says | Tickers, action statuses |
| Keyboard and pointer → drawer | The modal drawer traps and returns focus | UI focus |
| Developer LAN → next dev proxy | The dev proxy timeout changes how long a proxied request may live | Dev-only requests |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-03-01 | Elevation of privilege (cross-site request) | `POST /api/chat` (`app/api/chat.py`) | high | mitigate | `require_same_origin` on POST (`api/deps.py:45-62`); test `test_chat.py:153` | closed |
| T-03-02 | Tampering | LLM-chosen trades in `plan_actions` | high | mitigate | `normalize_ticker` + `TradeRequest` validation per action; trade checks inside one transaction (`services/chat.py:83-101`, `schemas.py:63-83`, `trading.py:77-101`) | closed |
| T-03-03 | Tampering (XSS) | Assistant content and errors in the chat panel | high | mitigate | React text children only; no raw-HTML sinks anywhere in frontend; `ChatPanel.test.tsx:174-187` | closed |
| T-03-04 | Denial of service | Message size | medium | mitigate | 1–2000 chars, stripped, extra=forbid (`schemas.py:35,92-100`); UI cap `Composer.tsx:103` | closed |
| T-03-05 | Information disclosure | Error responses | medium | mitigate | Fixed error details (`app/errors.py:6-12`), argument-free raises, generic 500 (`api/errors.py:66-87`) | closed |
| T-03-06 | Information disclosure | `create_llm_client` logging | high | mitigate | Logs only client choice and MODEL constant (`llm/client.py:48,53,55`); key cleared in tests | closed |
| T-03-07 | Repudiation | AI actions | low | mitigate | Every action result (executed or failed) stored with the assistant row in one transaction (`portfolio.py:193-211,403-407`) | closed |
| T-03-08 | Tampering | Runaway or hallucinated actions in `plan_actions` | high | mitigate | Caps of 10 trades / 10 watchlist changes applied before validation (`services/chat.py:32-35,83-102`) | closed |
| T-03-09 | Tampering (double execution) | `ChatService.send` | high | mitigate | Single-flight busy flag set without an await, released in `finally`; 409 (`services/chat.py:122-139`) | closed |
| T-03-10 | Tampering (partial state) | Failure paths | high | mitigate | Only `apply_chat_turn` writes chat rows, after `complete()` and `plan_actions()` succeed (`portfolio.py:204`, `services/chat.py:137`) | closed |
| T-03-11 | Tampering (prompt injection) | `build_messages` | medium | accept | See Accepted Risks Log AR-03-01 | closed |
| T-03-12 | Denial of service | Event loop during the LLM wait | medium | mitigate | No lock held during the model call (`services/chat.py:126-135`); `test_chat_failures.py:224-243` | closed |
| T-03-13 | Information disclosure | Prompt contents in logs | high | mitigate | No logging of prompts; no verbose/debug/callbacks in `app/`; `test_litellm_client.py:153-163` | closed |
| T-03-14 | Repudiation | Reset racing a turn | medium | mitigate | One lock across actions and storage, shared with reset (`portfolio.py:315,403-407`) | closed |
| T-03-15 | Denial of service (self) | `highlightStore` timers | low | mitigate | One timer per ticker, cleared on replace/end/reset (`highlightStore.ts:24,43-75`) | closed |
| T-03-16 | Tampering (XSS) | Ticker strings used as keys and attributes | low | mitigate | Used only as object keys, store lookups and React attributes | closed |
| T-03-17 | Information disclosure | Glow (none identified) | low | accept | See Accepted Risks Log AR-03-02 | closed |
| T-03-18 | Tampering (XSS) | `ChatMessage`, `Receipt`, `MessageList` | high | mitigate | Plain React text rendering; `ChatPanel.test.tsx:298-317` | closed |
| T-03-19 | Tampering (double execution) | `sendChat`, `retryChat` | high | mitigate | Synchronous `pending` set before first await; reconcile read on network failure (`chatStore.ts:165-275`) | closed |
| T-03-20 | Repudiation (stale state) | Reset while a reply is pending | medium | mitigate | Generation bump in `clearChat`, `isCurrent` checks drop stale results (`chatStore.ts:281-289`) | closed |
| T-03-21 | Denial of service (self) | A hung request | low | mitigate | `AbortSignal.timeout(45_000)` on `postChat` (`chatStore.ts:29,214`). Residual: reconcile reads have no timeout | closed |
| T-03-22 | Tampering | `finally:chat-collapsed` in localStorage | low | mitigate | Only exact `"true"` collapses; read errors mean expanded (`chatLayoutStore.ts:22-30`) | closed |
| T-03-23 | Denial of service (self) | Drawer focus trap | low | mitigate | Native `showModal()`; Esc, scrim click and close button all close (`ChatDrawer.tsx:29-81`) | closed |
| T-03-24 | Information disclosure | `next.config.ts` proxy timeout | low | accept | See Accepted Risks Log AR-03-03 | closed |
| T-03-25 | Repudiation (misleading UI) | Glow and toast after a reply | low | mitigate | Only `executed` actions glow, after refetch, skipped on reset (`chatStore.ts:105-142`) | closed |
| T-03-26 | Elevation of privilege | `litellm` and transitive packages | high | mitigate | Exact pin `litellm==1.113.4`, lock-only commit `da068cc` before install, hash-checked lock, compromised versions absent, blocking human review (approved), post-install `.pth`/sitecustomize scan clean | closed |
| T-03-27 | Information disclosure | API key and prompts in logs | high | mitigate | Failures log only `type(exc).__name__` (`litellm_client.py:89-92`); tests `test_litellm_client.py:143-163,278-288` | closed |
| T-03-28 | Information disclosure | `import litellm` loading the repo `.env` | high | mitigate | `LITELLM_MODE=PRODUCTION` set before the lazy import (`litellm_client.py:58-60`, `conftest.py:6-7`) | closed |
| T-03-29 | Denial of service (credit and latency) | Retries and timeouts | medium | mitigate | `num_retries=0`, `timeout=30`, outer `asyncio.timeout(35)`, single-flight chat | closed |
| T-03-30 | Tampering | Malformed or refused model output | medium | mitigate | Refusal, non-`stop` finish, bad JSON or shape → `LLMFailed` (502); `LLMReply` forbids extra keys (`litellm_client.py:96-115`) | closed |
| T-03-31 | Information disclosure | Remote cost-map fetch at import | low | mitigate | `LITELLM_LOCAL_MODEL_COST_MAP=True` set before import (`litellm_client.py:59`) | closed |
| T-03-32 | Spoofing (billed calls from tests) | Test suite and mock mode | high | mitigate | `LLM_MOCK` checked first; autouse fixture forces mock and clears key; smoke run gated on `FINALLY_LIVE_LLM=1` | closed |
| T-03-33 | Tampering (double execution) | `Composer`, Retry button in `ChatMessage` | high | mitigate | `canSend` requires not pending; IME guard; Send/Retry disabled while pending (`Composer.tsx:66-124`) | closed |
| T-03-SC | Tampering | pip installs (litellm, openai) — 03-09 | high | mitigate | Blocking human checkpoint before install (`03-09-PLAN.md:157`), approved; evidence as T-03-26 | closed |
| T-03-SC | Tampering | npm/pip installs — 03-01 … 03-08 | low | accept | See Accepted Risks Log AR-03-04 | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-03-01 | T-03-11 | Prompt injection is bounded: only the local user's own text, their own history and validated tickers reach the prompt, and every resulting action follows the manual-trade rules, so an injected instruction can do nothing the user could not do by hand | Plan 03-04 (accept disposition) | 2026-12-16 |
| AR-03-02 | T-03-17 | The glow reveals only data already on screen | Plan 03-03 (accept disposition) | 2026-12-16 |
| AR-03-03 | T-03-24 | Dev-only proxy timeout on a loopback-bound dev server; production export has no proxy | Plan 03-08 (accept disposition) | 2026-12-16 |
| AR-03-04 | T-03-SC (low) | No package is installed in plans 03-01 … 03-08 (confirmed by git); LiteLLM is added only in 03-09 behind a blocking human gate | Plans 03-01 … 03-08 (accept disposition) | 2026-12-16 |

*Accepted risks do not resurface in future audit runs.*

---

## Residuals and Carry-Forwards (non-blocking)

- **Live smoke evidence missing (03-09 Task 4):** T-03-29 and T-03-30 were verified only against fake completions. Both fail closed: an unexpected timeout exception class gives 502 instead of 504, and a `finish_reason`/`refusal` mismatch gives 502 on every turn. Nothing is executed or stored in either case.
- **T-03-21:** the reconcile reads (`getChat()` and `loadAll()`, `chatStore.ts:171`) have no timeout; a backend that accepts but never answers would leave Send disabled.
- **T-03-27:** LiteLLM's own DEBUG lines contain the prompt and a masked Authorization header. They stay hidden only because its logger inherits the root WARNING level; `LITELLM_LOG=DEBUG` or a root DEBUG level would expose them.
- **Phase 4:** Dockerfile must set `ENV LITELLM_MODE=PRODUCTION` and `ENV LITELLM_LOCAL_MODEL_COST_MAP=True`, install with `uv sync --frozen`, publish only on `127.0.0.1`, and re-run the backend suite on Python 3.12 (this venv is CPython 3.14.2).
- **Pre-existing:** the run command in the `backend/app/main.py` docstring uses `--host 0.0.0.0`; run that way outside Docker it listens on every interface, weakening the loopback assumption in T-03-29.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-16 | 34 (35 rows) | 34 | 0 | gsd-security-auditor (ASVS L1, block_on: high) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-16
