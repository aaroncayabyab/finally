// frontend/lib/chat/chatStore.ts
// The chat conversation (PLAN.md §8 GET/POST /api/chat, §10 "AI chat panel"), held outside React
// like the toast store so non-React code can read and drive it. One request is in flight at a
// time: `sendChat` claims `pending` synchronously before its first await, so a double submit
// sends nothing (RESEARCH Pitfall 11). A reply that executed an action refetches the account
// (PLAN.md §10: "Refetch that endpoint after each trade, chat action or reset").
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";

import { loadAll } from "@/lib/account/accountStore";
import { ApiError, NETWORK_ERROR } from "@/lib/api/client";
import { getChat, postChat } from "@/lib/api/endpoints";
import type { ChatMessage } from "@/lib/api/types";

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
  /** The first 503's detail; it stays for the session, since nothing can fix it without a reload. */
  unavailable: string | null;
  /** Bumped when the conversation is cleared, so responses that started earlier are dropped. */
  generation: number;
};

const initialState = (generation: number): ChatState => ({
  items: [],
  history: "idle",
  pending: false,
  unavailable: null,
  generation,
});

export const chatStore = createStore<ChatState>()(() => initialState(0));

let nextId = 1;

function item(message: ChatMessage, status: ChatItemStatus): ChatItem {
  return { id: nextId++, message, status, error: null, retryable: false };
}

function patchItem(id: number, next: Partial<ChatItem>): void {
  chatStore.setState((s) => ({
    items: s.items.map((it) => (it.id === id ? { ...it, ...next } : it)),
  }));
}

const isCurrent = (generation: number): boolean => chatStore.getState().generation === generation;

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
    const local = chatStore.getState().items.filter((it) => it.status !== "sent");
    chatStore.setState({
      items: [...messages.map((m) => item(m, "sent")), ...local],
      history: "ready",
    });
  } catch {
    if (!isCurrent(generation)) return;
    chatStore.setState({ history: "error" });
  }
}

const hasExecuted = (reply: ChatMessage): boolean =>
  reply.actions !== null &&
  [...reply.actions.watchlist_changes, ...reply.actions.trades].some(
    (action) => action.status === "executed",
  );

/** Send one message. Ignores blank text and any call while a request is pending. Never throws. */
export async function sendChat(text: string): Promise<void> {
  const content = text.trim();
  const state = chatStore.getState();
  if (content === "" || state.pending) return;

  const { generation } = state;
  const echo = item(
    { role: "user", content, actions: null, created_at: new Date().toISOString() },
    "pending",
  );
  chatStore.setState({ items: [...state.items, echo], pending: true });

  try {
    const reply = await postChat(content);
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
    }));
    if (hasExecuted(reply)) await loadAll();
  } catch (err) {
    if (!isCurrent(generation)) return;
    const status = err instanceof ApiError ? err.status : 0;
    const detail = err instanceof ApiError ? err.detail : NETWORK_ERROR;
    patchItem(echo.id, { status: "failed", error: detail, retryable: status !== 503 });
    chatStore.setState((s) => ({
      pending: false,
      unavailable: status === 503 ? detail : s.unavailable,
    }));
  }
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

/** Back to the initial state under a new generation, so in-flight responses from a prior test drop. */
export function _resetChatForTests(): void {
  nextId = 1;
  chatStore.setState(initialState(chatStore.getState().generation + 1), true);
}
