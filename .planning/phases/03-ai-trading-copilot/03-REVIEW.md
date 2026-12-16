---
phase: 03-ai-trading-copilot
reviewed: 2026-12-15T00:00:00Z
depth: standard
files_reviewed: 74
files_reviewed_list:
  - backend/app/api/chat.py
  - backend/app/api/errors.py
  - backend/app/api/schemas.py
  - backend/app/errors.py
  - backend/app/llm/__init__.py
  - backend/app/llm/client.py
  - backend/app/llm/litellm_client.py
  - backend/app/llm/mock.py
  - backend/app/llm/prompt.py
  - backend/app/llm/schema.py
  - backend/app/llm/smoke.py
  - backend/app/main.py
  - backend/app/services/chat.py
  - backend/app/services/portfolio.py
  - backend/pyproject.toml
  - backend/tests/api/test_chat.py
  - backend/tests/api/test_chat_execution.py
  - backend/tests/api/test_chat_failures.py
  - backend/tests/conftest.py
  - backend/tests/llm/test_client.py
  - backend/tests/llm/test_litellm_client.py
  - backend/tests/llm/test_prompt.py
  - backend/tests/llm/test_schema.py
  - backend/tests/llm/test_smoke.py
  - backend/tests/test_import_cycles.py
  - frontend/README.md
  - frontend/app/globals.css
  - frontend/components/Panel.tsx
  - frontend/features/Workstation.tsx
  - frontend/features/Workstation.test.tsx
  - frontend/features/chat/AvatarMark.tsx
  - frontend/features/chat/ChatDock.tsx
  - frontend/features/chat/ChatDrawer.tsx
  - frontend/features/chat/ChatLayout.test.tsx
  - frontend/features/chat/ChatMessage.tsx
  - frontend/features/chat/ChatPanel.tsx
  - frontend/features/chat/ChatPanel.test.tsx
  - frontend/features/chat/ChatRail.tsx
  - frontend/features/chat/ChatToggle.tsx
  - frontend/features/chat/Composer.tsx
  - frontend/features/chat/Composer.test.tsx
  - frontend/features/chat/MessageList.tsx
  - frontend/features/chat/Receipt.tsx
  - frontend/features/chat/Receipt.test.tsx
  - frontend/features/conformance.test.tsx
  - frontend/features/header/Header.tsx
  - frontend/features/header/Header.test.tsx
  - frontend/features/heatmap/Heatmap.tsx
  - frontend/features/heatmap/Heatmap.test.tsx
  - frontend/features/positions/PositionsTable.tsx
  - frontend/features/positions/PositionsTable.test.tsx
  - frontend/features/reset/ResetDialog.test.tsx
  - frontend/features/resilience.test.tsx
  - frontend/features/watchlist/AddTickerForm.tsx
  - frontend/features/watchlist/WatchlistPanel.tsx
  - frontend/features/watchlist/WatchlistPanel.test.tsx
  - frontend/features/watchlist/WatchlistRow.tsx
  - frontend/hooks/useGlow.ts
  - frontend/hooks/useGlow.test.tsx
  - frontend/lib/account/actions.ts
  - frontend/lib/account/actions.test.ts
  - frontend/lib/api/endpoints.ts
  - frontend/lib/api/types.ts
  - frontend/lib/chat/chatLayoutStore.ts
  - frontend/lib/chat/chatLayoutStore.test.ts
  - frontend/lib/chat/chatStore.ts
  - frontend/lib/chat/chatStore.test.ts
  - frontend/lib/format.ts
  - frontend/lib/format.test.ts
  - frontend/lib/ui/highlightStore.ts
  - frontend/lib/ui/highlightStore.test.ts
  - frontend/next.config.ts
  - frontend/testing/media.ts
findings:
  critical: 2
  warning: 6
  info: 7
  total: 15
  necessity: 1
status: issues_found
---

# Phase 3: Code Review Report

**Reviewed:** 2026-12-15T00:00:00Z
**Depth:** standard
**Files Reviewed:** 74
**Status:** issues_found

## Summary

I reviewed the chat backend (LLM seam, prompt, schema, mock, LiteLLM client, chat service, the chat turn in `Portfolio`, routes and error mapping) and the chat frontend (store, layout store, panel, composer, receipts, glow system and the panels it touches). Test files were checked only for reliability. I read `necessity-review.md` before classifying.

The backend's happy path is solid. The LLM call holds no lock, the reply is parsed strictly, each action is validated with the same `TradeRequest` as manual trades, and failures map to fixed details. The weak points are where the client and the server have to agree on what happened:

- The chat store's reconcile logic finds a stored turn by its index in the history, and that index is wrong whenever the history did not load. A retry can then run the trades a second time.
- A reset that lands while a chat reply is in flight drops the reply in the browser. The server still runs the reply's trades on the freshly reset account, so the UI shows the wrong account.
- On the server, a chat turn's actions are committed before the turn is stored. A failure in between returns a 500, which the client treats as retryable.

The orchestrator's four items:

- **Confirmed:** the reconcile reads have no timeout (WR-01).
- **Confirmed, and wider than stated:** after a failed history load, a network error reports the message as not stored (CR-01). The wrong index also affects any later send while the history stays in error.
- **Confirmed:** the composer is 2 px short (WR-03). Tailwind's preflight sets `border-box`, and `scrollHeight` leaves out the 2 px border.
- **Confirmed:** receipt truncation clips the fill price (WR-04). At the docked width, even an ordinary receipt overflows.

I checked every finding against the source myself. None is copied from 03-UI-REVIEW.md or 03-SECURITY.md.

## Narrative Findings (AI reviewer)

## Critical Issues

### CR-01: Reconcile matches the stored turn by a wrong index after a failed history load, so Retry can run trades twice

**File:** `frontend/lib/chat/chatStore.ts:146-147, 154-158, 202, 223`
**Issue:** `canSend` allows sending while `history === "error"` (line 147). `submit` sets `known` to the number of `"sent"` items in the browser (line 202), not the number of rows on the server. After a failed `GET /api/chat`, the store holds no sent rows, so `known` is 0 while the server holds N rows.

On a network error or the 45 s abort, `reconcile` calls `storedTurn(messages, 0, content)`, which looks at `messages[0]`, the oldest stored message, instead of the new turn at `messages[N]`. It returns false even when the server executed and stored the turn. The echo is then failed with `retryable: true`. Retry posts the same text again and runs the trades a second time, which breaks the module's own promise: "a turn the server already stored is never offered for a second send" (lines 13-14).

The same off-by-N applies to every later send while the history stays in `"error"`, because `known` only counts the turns sent in this page view.
**Fix:** Do not depend on an index the browser may not know. Match the turn at the tail of the fresh history, and when the history is not `"ready"`, do not offer Retry without a positive check:
```ts
function storedTurn(messages: ChatMessage[], content: string, sentAt: number): boolean {
  const asked = messages.at(-2);
  const answered = messages.at(-1);
  return (
    asked?.role === "user" &&
    asked.content === content &&
    Date.parse(asked.created_at) >= sentAt - 5_000 && // server clock, 1 s resolution
    answered?.role === "assistant"
  );
}
```
The robust fix is a client-generated idempotency key on `POST /api/chat`, stored with the user row and checked by the server before it executes anything.

### CR-02: A reset during an in-flight chat reply leaves the AI's trades on the fresh account while the UI shows the reset state

**File:** `frontend/lib/account/actions.ts:74-80`, `frontend/lib/chat/chatStore.ts:231, 252`, `backend/app/services/chat.py:135-137`, `backend/app/services/portfolio.py:403-407`
**Issue:** The LLM call runs outside the portfolio lock. If the user confirms Reset while a reply is pending (nothing blocks this, since `ResetDialog` does not check `pending`), the reset commits first. Then `apply_chat_turn` takes the lock and executes the reply's trades on the new $10,000 account, and stores the turn in the chat that was just cleared. The backend's own test accepts this outcome: `counts() in {(2, 1), (0, 0)}`, "wholly after the reset" (`tests/api/test_chat_failures.py:290-302`).

In the browser, `resetAccount` calls `clearChat()`, which bumps `generation`. When the reply arrives, `submit` returns at line 231 and never reaches `afterReply` (line 252), so `loadAll()` is skipped. The header, positions table and heatmap keep showing $10,000 with no positions while the server holds the AI's position. The view stays wrong until another action refetches it, and the reply only appears after a page reload.
**Fix:** Fix it on the server. Give `Portfolio` a reset epoch that `reset()` increments. `ChatService.send` captures it before the LLM call, and `apply_chat_turn` raises (for example a 409, "The account was reset; nothing was executed") when it changed. As a client-side safety net, also refetch the account when a stale-generation reply carries executed actions:
```ts
if (!isCurrent(generation)) {
  if (executedTickers(reply).length > 0) void loadAll();
  return;
}
```

## Warnings

### WR-01: Reconcile reads have no timeout, so the composer can stay locked indefinitely

**File:** `frontend/lib/chat/chatStore.ts:171, 223, 248-250`
**Issue:** After a network error or the 45 s abort, `reconcile` awaits `getChat()` and `loadAll()` with no `AbortSignal`. `pending` is cleared only in the `finally` that runs after `reconcile` returns. If the server accepts connections but does not answer (a wedged event loop, which is the likely reason the POST timed out), both reads can hang until the browser's own limit, which is minutes or never. Meanwhile Send and Retry stay disabled and "FinAlly is thinking…" keeps spinning, even though the client already gave up on the reply.
**Fix:** Bound both reads, for example with `AbortSignal.timeout(10_000)` passed through `getChat(signal)` and the refresh fetches, or `Promise.race` against a timer. Treat a timeout as "not confirmed stored". Also consider clearing `pending` before reconciling and showing a separate "checking…" state.

### WR-02: A chat turn's actions commit separately from the turn record; a later failure returns a retryable 500 or stores a false "failed"

**File:** `backend/app/services/portfolio.py:403-407, 294-295, 369-370, 434-436, 447-449`; `frontend/lib/chat/chatStore.ts:226-227`
**Issue:** Each trade and watchlist change commits in its own transaction (`_trade_unit`, `_add_watch_unit`), and the turn is stored afterwards by `_chat_turn_unit`. This creates two inconsistencies:
1. If `_chat_turn_unit` raises (a SQLite error, or `json.dumps(..., allow_nan=False)` raising `ValueError`), the request becomes a generic 500. The trades are already committed, but no chat row exists. The frontend treats every non-503 HTTP error as retryable (`fail(echo.id, detail, status !== 503)`), so Retry runs the trades again. PLAN.md §9 step 7 also requires the results of every action to be stored.
2. `_trade_locked` and `_add_watch_locked` call `_sync_priced_tickers()` after the commit. If that raises, `_run_trade`/`_run_watch` catch the exception and record `"status": "failed", "error": "Internal error"` for an action that executed. That false record is stored, sent back to the LLM in history, and keeps the client from refetching or glowing the ticker.

**Fix:** Run the actions and the chat insert in one `BEGIN IMMEDIATE` unit of work: call `trading.apply_trade` and the watchlist SQL on a single connection inside one `transaction()`, and run `_sync_priced_tickers` once after the commit, outside the per-action `try`. If they stay separate, at least catch post-commit errors separately so a committed action is never reported as failed, and have the client treat 500 from `/api/chat` as "unknown" (reconcile) rather than retryable.

### WR-03: Composer auto-grow is 2 px short, so a two-line message scrolls inside the textarea

**File:** `frontend/features/chat/Composer.tsx:58-64, 109-110`
**Issue:** Tailwind's preflight (`@import "tailwindcss"`, globals.css:4) sets `box-sizing: border-box`, and the textarea has a 1 px `border`. `scrollHeight` includes the padding but not the border. Setting `height = scrollHeight` therefore leaves `clientHeight = scrollHeight - 2`. Any content taller than the 40 px minimum overflows by 2 px. With `overflow-y-auto`, the textarea becomes scrollable (a scrollbar shows on non-overlay platforms), and the top line is nudged up by 2 px while the caret is on the last line. One line is unaffected only because `max(36, 40)` clamps it.
**Fix:**
```ts
el.style.height = "auto";
const border = el.offsetHeight - el.clientHeight; // 2 px here
const height = Math.min(Math.max(el.scrollHeight + border, MIN_HEIGHT_PX), MAX_HEIGHT_PX);
el.style.height = `${height}px`;
```

### WR-04: Receipt truncation clips the fill price, the key fact of an executed trade

**File:** `frontend/features/chat/Receipt.tsx:42-44, 73`
**Issue:** The whole phrase is a single `truncate` span. CSS truncation clips at the end, and " at $812.40" is the last segment, so the fill price is the first thing lost. In the 360 px docked panel, the phrase column is about 190 px wide:

- 360 px panel minus 2 px of panel border and 32 px of log padding
- minus 24 px for the avatar column
- minus 26 px of receipt border and padding
- minus 24 px for the icon and its gap
- minus about 58 px for the "Executed" label and its gap

An ordinary "Bought 10 NVDA at $812.40" is already about that wide, and any fractional quantity or ticker with a class suffix overflows. In the drawer (`max-w-[calc(100vw-32px)]`) on a phone it is narrower still. The `title` fallback works only on hover, so touch users cannot recover the price.
**Fix:** Let the phrase wrap (`[overflow-wrap:anywhere]` instead of `truncate`). Alternatively, render the price in its own `shrink-0` span after a truncating ticker/quantity span, so only the less important part is clipped.

### WR-05: Enter that confirms an IME composition sends the message in Safari

**File:** `frontend/features/chat/Composer.tsx:82-88`
**Issue:** The IME guard checks only `event.nativeEvent.isComposing`. In WebKit, `compositionend` fires before the `keydown` of the confirming Enter, and that `keydown` reports `isComposing === false` with `keyCode === 229`. Japanese, Chinese and Korean users in Safari therefore send a half-finished message when they confirm a conversion, and a chat message can trade. The unit test only covers `isComposing: true` (Composer.test.tsx:75).
**Fix:**
```ts
if (event.nativeEvent.isComposing || event.keyCode === 229) return;
```
Alternatively, track composition with `onCompositionStart`/`onCompositionEnd` and ignore the first Enter after `compositionend`.

### WR-06: A reply that lands after the client gave up is never shown, and the account is not refetched

**File:** `frontend/lib/chat/chatStore.ts:165-184, 31`
**Issue:** On a 45 s abort or a dropped connection (status 0), `reconcile` re-reads the history immediately. The server keeps processing: `ChatService.send` is not cancelled, the LLM ceiling is 35 s, and lock waits and DB work come after it. A turn that is still being processed is therefore "not stored" at that moment, and the echo fails as retryable. When the turn commits a moment later, nothing re-reads the chat or the account, so the executed trades never appear in the log, the positions stay stale, and no glow or toast fires. `TIMEOUT_COPY` says "Check the conversation above before you retry", but the conversation above is never updated with the late turn. A Retry after the server finishes runs the trades again. A Retry before that gets 409, which is also retryable.
**Fix:** After a "not stored" result, poll `GET /api/chat` (and `loadAll`) a few times with backoff for up to about 40 s, or until a 409 from a probe clears, before offering Retry. Alternatively, use the idempotency key from CR-01, which makes Retry safe on its own.

## Info

### IN-01: Client `trim()` and server `strip()` disagree on some characters, so `storedTurn` can miss a stored turn

**File:** `frontend/lib/chat/chatStore.ts:157, 260`; `backend/app/api/schemas.py:99`
**Issue:** The echo content is trimmed with JS `String.prototype.trim`, and the server stores Python `str.strip()` output. These differ at the edges of the string: JS strips U+FEFF and Python does not; Python strips U+001C to U+001F and JS does not. A message that starts or ends with one of these characters is stored differently from the echo, so `asked.content === content` fails and Retry is offered for a stored turn.
**Fix:** Compare after normalizing both sides the same way, or use the server's echo from the stored row (an idempotency key avoids comparing text at all).

### IN-02: Composer hard-codes `maxLength={2000}` next to its own `MAX_LENGTH` constant

**File:** `frontend/features/chat/Composer.tsx:31, 103`
**Issue:** The counter uses `MAX_LENGTH`, but the attribute uses a literal, so changing one can leave the other behind.
**Fix:** Use `maxLength={MAX_LENGTH}`.

### IN-03: `watch` is rebound to a different type inside `ChatService.send`

**File:** `backend/app/services/chat.py:130, 136`
**Issue:** `watch` is first the watchlist entries (`list[dict]`) for the prompt, then the planned watchlist commands. A type checker flags this, and a later edit could pass the wrong one to `apply_chat_turn`.
**Fix:** Rename the first one to `watchlist` and the second to `watch_plan`.

### IN-04: Two private `_failed_trade` helpers build the same result shape

**File:** `backend/app/services/chat.py:59-67`, `backend/app/services/portfolio.py:244-252`
**Issue:** Both build the PLAN.md §8 failed-trade dict. Because the shape is defined twice, the two can drift apart.
**Fix:** Keep one public helper in `portfolio.py` (next to `_watch_result`) and call it from `plan_actions`.

### IN-05: Hydration snapshot renders the docked, expanded chat first on every viewport

**File:** `frontend/lib/chat/chatLayoutStore.ts:55, 85`, `frontend/features/Workstation.tsx:60, 111`
**Issue:** Both `useSyncExternalStore` server snapshots return "docked, expanded". On narrow viewports, and for users who collapsed the panel, the first client render mounts `ChatDock`'s 360 px panel and then switches to the drawer or rail. This causes a visible layout jump. It also means a mount, unmount and mount of `ChatPanel`, and the `Composer` draft (local state) is lost whenever the viewport crosses 1280 px.
**Fix:** Render nothing in the chat slot until mounted (a `useHydrated` flag). Keep the draft in the chat store so it survives the switch between dock and drawer.

### IN-06: History "Retry" stays clickable during a pending send and can drop the just-sent turn from view

**File:** `frontend/features/chat/MessageList.tsx:144`, `frontend/lib/chat/chatStore.ts:84-94`
**Issue:** After a failed history load, a send is allowed. If the user clicks the history Retry while the send is pending, the following order can occur: the GET reads the database before the turn is stored, the POST resolves (echo and reply marked `"sent"`), and then the GET resolves. In that case `localItems` drops both sent items and the server list does not contain them, so the turn disappears until a reload. The window is narrow but reachable.
**Fix:** Disable the history Retry while `pending`, or have `loadChatHistory` keep the `"sent"` items created after it started.

### IN-07: Impossible-state guard — `typeof window === "undefined"` in `isChatVisible`

**File:** `frontend/lib/chat/chatLayoutStore.ts:124`
**Category:** necessity
**Issue:** The only callers are `afterReply` (chatStore.ts:135) and `fail` (chatStore.ts:192). Both run only after an awaited `fetch` settles in the browser, which never happens during the static-export prerender. The guarded state therefore cannot be reached, unlike the `useSyncExternalStore` server snapshots, which do run on the server. This rests on reading the call sites, so it is judgment-based.
**Fix:** Remove the guard, or keep it with a comment that it is only for direct use in tests.

---

_Reviewed: 2026-12-15T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
