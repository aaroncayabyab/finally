// frontend/lib/chat/chatStore.ts
// The chat conversation (PLAN.md §8 GET/POST /api/chat, §10 "AI chat panel"), held outside React
// like the toast store so non-React code can read and drive it. Every send outcome the panel
// shows is decided here (03-UI-SPEC "Message list", "Send failures other than 503", "Unavailable
// notice", "Reset interaction"):
// - One request is in flight at a time: a send claims `pending` synchronously before its first
//   await, so a double submit sends nothing (RESEARCH Pitfall 11).
// - A reply that executed an action refetches the account (PLAN.md §10), then glows the affected
//   tickers (03-UI-SPEC "AI did this highlight", CHATUI-05).
// - A reply or failure that lands while the panel is hidden pushes one toast (03-UI-SPEC "Reply
//   while the panel is hidden"). Glow and toast derive only from server action results (T-03-25).
// - A 503 latches `unavailable` until reload; other HTTP errors fail the message with Retry.
// - A network error or the 45 s client timeout re-reads the conversation before failing, and looks
//   for the turn in the fresh server rows by its text and server time, never by a browser-side
//   count, so a turn the server already stored is never offered for a second send, whether the
//   history was loaded, never loaded or failed to load (CR-01).
// - `clearChat` bumps `generation`; every result from an older generation is dropped (Pitfall 13).
// The clock (`now`) is captured by these actions, never read during render.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { loadAll } from "@/lib/account/accountStore";
import { ApiError, NETWORK_ERROR } from "@/lib/api/client";
import { getChat, postChat } from "@/lib/api/endpoints";
import type { ChatMessage } from "@/lib/api/types";
import { isChatVisible } from "@/lib/chat/chatLayoutStore";
import { highlightTickers } from "@/lib/ui/highlightStore";
import { pushToast } from "@/lib/ui/toastStore";

/** The client gives up on a reply after this long (the server's own LLM timeout is 30 s). */
export const CHAT_TIMEOUT_MS = 45_000;

export const TIMEOUT_COPY = "No reply arrived. Check the conversation above before you retry.";

export type ChatItemStatus = "sent" | "pending" | "failed";

/** One rendered message. Pending and failed items exist only in browser memory. */
export type ChatItem = {
  id: number;
  message: ChatMessage;
  status: ChatItemStatus;
  error: string | null;
  /** False for a 503: the same text would fail again until the server has a key. */
  retryable: boolean;
};

export type ChatState = {
  items: ChatItem[];
  history: "idle" | "loading" | "ready" | "error";
  pending: boolean;
  /** The first 503's detail; it stays until reload, since nothing else can add a key. */
  unavailable: string | null;
  /** Bumped when the conversation is cleared, so responses that started earlier are dropped. */
  generation: number;
  /** Date.now() at the last change to items, for formatChatTime's "today" (never read in render). */
  now: number;
};

const initialState = (generation: number): ChatState => ({
  items: [],
  history: "idle",
  pending: false,
  unavailable: null,
  generation,
  now: Date.now(),
});

export const chatStore = createStore<ChatState>()(() => initialState(0));

let nextId = 1;

function item(message: ChatMessage, status: ChatItemStatus): ChatItem {
  return { id: nextId++, message, status, error: null, retryable: false };
}

const isCurrent = (generation: number): boolean => chatStore.getState().generation === generation;

/** Items that only the browser knows about (the server stores sent turns). */
const localItems = (items: ChatItem[], except?: number): ChatItem[] =>
  items.filter((it) => it.status !== "sent" && it.id !== except);

/**
 * Load the stored conversation (oldest first). Messages sent before it settles keep their place
 * below it unless already sent (a sent turn is in the server's history). Never throws.
 */
export async function loadChatHistory(): Promise<void> {
  const generation = chatStore.getState().generation;
  chatStore.setState({ history: "loading" });
  try {
    const messages = await getChat();
    if (!isCurrent(generation)) return;
    chatStore.setState((s) => ({
      items: [...messages.map((m) => item(m, "sent")), ...localItems(s.items)],
      history: "ready",
      now: Date.now(),
    }));
  } catch {
    if (!isCurrent(generation)) return;
    chatStore.setState({ history: "error" });
  }
}

/** Every action result of a reply, in execution order (watchlist changes, then trades). */
const actionsOf = (reply: ChatMessage) =>
  reply.actions === null ? [] : [...reply.actions.watchlist_changes, ...reply.actions.trades];

/** The tickers of executed actions, de-duplicated, in reply order. Failed actions never glow. */
const executedTickers = (reply: ChatMessage): string[] => [
  ...new Set(actionsOf(reply).flatMap((a) => (a.status === "executed" ? [a.ticker] : []))),
];

/** "2 executed", "1 executed · 1 failed", "1 failed"; undefined when there were no actions. */
function actionSummary(executed: number, failed: number): string | undefined {
  const parts = [
    ...(executed > 0 ? [`${executed} executed`] : []),
    ...(failed > 0 ? [`${failed} failed`] : []),
  ];
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/**
 * Finish a reply the store accepted: refetch the account when an action executed (unless the
 * caller already did), glow the executed tickers once the new rows exist, and toast when the
 * panel is hidden. A reset during the refetch (a newer generation) skips both.
 */
async function afterReply(
  reply: ChatMessage,
  generation: number,
  refetched: boolean,
): Promise<void> {
  const tickers = executedTickers(reply);
  if (tickers.length > 0) {
    if (!refetched) await loadAll();
    if (!isCurrent(generation)) return;
    highlightTickers(tickers, "ai");
  }
  if (isChatVisible()) return;
  const actions = actionsOf(reply);
  const failed = actions.filter((a) => a.status === "failed").length;
  pushToast(
    failed > 0 ? "error" : "success",
    "FinAlly replied",
    actionSummary(actions.length - failed, failed),
  );
}

/** Sending is possible: no request in flight, history settled, and chat not latched off. */
const canSend = (s: ChatState): boolean =>
  !s.pending && s.history !== "loading" && s.unavailable === null;

/**
 * How far before the send a stored turn's server `created_at` may be and still count as this
 * send. It applies only when the history was not loaded at send time (idle or error), where the
 * page cannot tell its own turn from older ones any other way. It absorbs clock drift between the
 * browser and the server on the same host (PLAN.md §11 publishes on 127.0.0.1 only) and the
 * server's one-second `created_at` resolution. Widening it can only report a lost turn as stored,
 * never offer a stored turn for Retry, so any error falls on the safe side (T-03-19).
 */
export const STORED_TURN_WINDOW_MS = 60_000;

/**
 * What the store knew when a send started, captured before its first update. A history reload
 * that lands while the send is pending must not change which rows count as already known.
 */
type SentTurn = {
  content: string;
  /** Date.now() at send time. */
  sentAt: number;
  /** The history was loaded at send time, so every older stored turn is in `held`. */
  historyReady: boolean;
  /** The user rows the page held as sent; each carries the server's `created_at`. */
  held: ChatMessage[];
};

/**
 * Trim the way both ends do. The browser's `trim` and the server's pydantic strip agree on `\s`
 * except NEL (U+0085), which the server strips and the browser keeps (IN-01), so it is added here.
 */
const normalizeChatText = (text: string): string =>
  text.replace(/^[\s\u0085]+|[\s\u0085]+$/g, "");

/**
 * After a network error or timeout, find the turn in the fresh server rows, with no browser-side
 * index: a user row with the same normalized text, followed by an assistant row. A pair the page
 * already held as sent when the send started (same text and server `created_at`) is an earlier
 * turn and never counts. When the history was not loaded at send time, a pair must also be stored
 * no earlier than STORED_TURN_WINDOW_MS before the send. Returns the stored assistant row of the
 * last such pair, or null when the turn was not stored.
 */
function storedReply(messages: ChatMessage[], turn: SentTurn): ChatMessage | null {
  const content = normalizeChatText(turn.content);
  const known = new Map<string, number>();
  for (const m of turn.held) {
    if (normalizeChatText(m.content) === content) {
      known.set(m.created_at, (known.get(m.created_at) ?? 0) + 1);
    }
  }
  const earliest = turn.sentAt - STORED_TURN_WINDOW_MS;
  let reply: ChatMessage | null = null;
  for (let i = 0; i < messages.length - 1; i++) {
    const asked = messages[i];
    const answered = messages[i + 1];
    if (asked.role !== "user" || answered.role !== "assistant") continue;
    if (normalizeChatText(asked.content) !== content) continue;
    const seen = known.get(asked.created_at) ?? 0;
    if (seen > 0) {
      known.set(asked.created_at, seen - 1);
      continue;
    }
    // Written so that an unparseable created_at (NaN) counts as inside the window.
    if (turn.historyReady || !(Date.parse(asked.created_at) < earliest)) reply = answered;
  }
  return reply;
}

/**
 * Settle a send that got no HTTP response. The conversation and the account are re-read first
 * (the server may have executed and stored the turn); a stored turn replaces the local echo,
 * otherwise the echo fails with the network or timeout copy.
 */
async function reconcile(
  echo: ChatItem,
  turn: SentTurn,
  timedOut: boolean,
  generation: number,
): Promise<void> {
  const [messages] = await Promise.all([getChat().catch(() => null), loadAll()]);
  if (!isCurrent(generation)) return;
  const reply = messages === null ? null : storedReply(messages, turn);
  if (messages !== null && reply !== null) {
    chatStore.setState((s) => ({
      items: [...messages.map((m) => item(m, "sent")), ...localItems(s.items, echo.id)],
      history: "ready",
      now: Date.now(),
    }));
    // The account was re-read above, alongside the conversation.
    await afterReply(reply, generation, true);
    return;
  }
  fail(echo.id, timedOut ? TIMEOUT_COPY : NETWORK_ERROR, true);
}

/** Fail a send that is still current, and toast its error copy when the panel is hidden. */
function fail(id: number, error: string, retryable: boolean): void {
  chatStore.setState((s) => ({
    items: s.items.map((it) => (it.id === id ? { ...it, status: "failed", error, retryable } : it)),
    now: Date.now(),
  }));
  if (!isChatVisible()) pushToast("error", "FinAlly couldn't reply", error);
}

/**
 * Claim the single request slot, then post `content`. `replacing` is removed in the same update
 * that adds the new pending echo (Retry). The caller has already checked `canSend`.
 */
async function submit(content: string, replacing?: number): Promise<void> {
  const state = chatStore.getState();
  const { generation } = state;
  const now = Date.now();
  const turn: SentTurn = {
    content,
    sentAt: now,
    historyReady: state.history === "ready",
    held: state.items
      .filter((it) => it.status === "sent" && it.message.role === "user")
      .map((it) => it.message),
  };
  const echo = item(
    { role: "user", content, actions: null, created_at: new Date(now).toISOString() },
    "pending",
  );
  chatStore.setState({
    items: [...state.items.filter((it) => it.id !== replacing), echo],
    pending: true,
    now,
  });

  const timeout = AbortSignal.timeout(CHAT_TIMEOUT_MS);
  let reply: ChatMessage;
  try {
    try {
      reply = await postChat(content, timeout);
    } catch (err) {
      if (!isCurrent(generation)) return;
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 0) {
        await reconcile(echo, turn, timeout.aborted, generation);
        return;
      }
      const detail = err instanceof ApiError ? err.detail : NETWORK_ERROR;
      fail(echo.id, detail, status !== 503);
      if (status === 503) chatStore.setState({ unavailable: detail });
      return;
    }
    if (!isCurrent(generation)) return;
    chatStore.setState((s) => ({
      items: [
        ...s.items.map((it) =>
          it.id === echo.id
            ? {
                ...it,
                status: "sent" as const,
                message: { ...it.message, created_at: reply.created_at },
              }
            : it,
        ),
        item(reply, "sent"),
      ],
      pending: false,
      now: Date.now(),
    }));
  } finally {
    // A stale send must not touch `pending`: clearChat reset it, and a newer send may own it.
    if (isCurrent(generation)) chatStore.setState({ pending: false });
  }
  await afterReply(reply, generation, false);
}

/**
 * Send one message. Ignores blank text, and any call while a request is pending, while the
 * history is loading, or once chat is unavailable. Never throws.
 */
export async function sendChat(text: string): Promise<void> {
  const content = text.trim();
  if (content === "" || !canSend(chatStore.getState())) return;
  await submit(content);
}

/**
 * Remove a failed, retryable message and send its text again as a new pending message at the
 * bottom. Does nothing while another request is pending or for any other message.
 */
export async function retryChat(id: number): Promise<void> {
  const state = chatStore.getState();
  if (!canSend(state)) return;
  const target = state.items.find((it) => it.id === id);
  if (target === undefined || target.status !== "failed" || !target.retryable) return;
  await submit(target.message.content, id);
}

/**
 * Empty the conversation after a reset: a new generation, so any reply or history load in flight
 * is dropped. `unavailable` stays, because a reset does not add a key.
 */
export function clearChat(): void {
  chatStore.setState((s) => ({
    items: [],
    pending: false,
    history: "ready",
    generation: s.generation + 1,
    now: Date.now(),
  }));
}

export function useChatItems(): ChatItem[] {
  return useStore(chatStore, (s) => s.items);
}

export function useChatHistoryStatus(): ChatState["history"] {
  return useStore(chatStore, (s) => s.history);
}

export function useChatPending(): boolean {
  return useStore(chatStore, (s) => s.pending);
}

export function useChatUnavailable(): string | null {
  return useStore(chatStore, (s) => s.unavailable);
}

/** The clock captured by the last change to the conversation, for formatChatTime. */
export function useChatNow(): number {
  return useStore(chatStore, (s) => s.now);
}

/** Back to the initial state under a new generation, so in-flight responses from a prior test drop. */
export function _resetChatForTests(): void {
  nextId = 1;
  chatStore.setState(initialState(chatStore.getState().generation + 1), true);
}
