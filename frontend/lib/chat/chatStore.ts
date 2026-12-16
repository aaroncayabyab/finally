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
// - A network error or the 45 s client timeout re-reads the conversation before failing, so a turn
//   the server already stored is never offered for a second send.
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
 * After a network error or timeout, decide from the server whether the turn was stored. `known`
 * is how many server rows the store held at send time; the turn is stored when the row at that
 * index is a user row with the same text and the next row is an assistant row.
 */
function storedTurn(messages: ChatMessage[], known: number, content: string): boolean {
  const asked = messages[known];
  const answered = messages[known + 1];
  return asked?.role === "user" && asked.content === content && answered?.role === "assistant";
}

/**
 * Settle a send that got no HTTP response. The conversation and the account are re-read first
 * (the server may have executed and stored the turn); a stored turn replaces the local echo,
 * otherwise the echo fails with the network or timeout copy.
 */
async function reconcile(
  echo: ChatItem,
  known: number,
  timedOut: boolean,
  generation: number,
): Promise<void> {
  const [messages] = await Promise.all([getChat().catch(() => null), loadAll()]);
  if (!isCurrent(generation)) return;
  if (messages !== null && storedTurn(messages, known, echo.message.content)) {
    chatStore.setState((s) => ({
      items: [...messages.map((m) => item(m, "sent")), ...localItems(s.items, echo.id)],
      history: "ready",
      now: Date.now(),
    }));
    // The account was re-read above, alongside the conversation.
    await afterReply(messages[known + 1], generation, true);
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
  const known = state.items.filter((it) => it.status === "sent").length;
  const now = Date.now();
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
        await reconcile(echo, known, timeout.aborted, generation);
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
