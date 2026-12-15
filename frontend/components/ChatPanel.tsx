"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api as defaultApi, ApiError } from "@/lib/api";
import { fmtPrice, fmtQty } from "@/lib/format";
import type { ChatActions, ChatMessage, TradeAction, WatchlistAction } from "@/lib/types";

type ChatApi = Pick<typeof defaultApi, "getChat" | "sendChat">;

interface ChatPanelProps {
  open: boolean;
  onClose: () => void;
  /** Called after an assistant reply that carried any actions, so the app can refetch. */
  onActions?: (actions: ChatActions) => void;
  client?: ChatApi;
}

export function describeTrade(t: TradeAction): string {
  const qty = fmtQty(t.quantity);
  if (t.status === "executed") {
    const at = t.price != null ? ` at ${fmtPrice(t.price)}` : "";
    return `${t.side === "buy" ? "Bought" : "Sold"} ${qty} ${t.ticker}${at}`;
  }
  return `${t.side === "buy" ? "Buy" : "Sell"} ${qty} ${t.ticker} failed: ${t.error ?? "unknown error"}`;
}

export function describeWatchlist(w: WatchlistAction): string {
  if (w.status === "executed") {
    return w.action === "add" ? `Added ${w.ticker} to watchlist` : `Removed ${w.ticker} from watchlist`;
  }
  return `Couldn't ${w.action} ${w.ticker}: ${w.error ?? "unknown error"}`;
}

function ActionList({ actions }: { actions: ChatActions | null }) {
  if (!actions) return null;
  const items = [
    ...(actions.watchlist_changes ?? []).map((w) => ({ kind: "watchlist", status: w.status, text: describeWatchlist(w) })),
    ...(actions.trades ?? []).map((t) => ({ kind: "trade", status: t.status, text: describeTrade(t) })),
  ];
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1" data-testid="chat-actions">
      {items.map((a, i) => (
        <li
          key={i}
          data-testid="chat-action"
          data-kind={a.kind}
          data-status={a.status}
          className={`flex items-start gap-2 border-l-2 py-0.5 pl-2 text-[12px] ${
            a.status === "executed" ? "border-up text-up" : "border-down text-down"
          }`}
        >
          <span aria-hidden className="mt-[1px] font-bold">
            {a.status === "executed" ? "✓" : "✕"}
          </span>
          <span>{a.text}</span>
        </li>
      ))}
    </ul>
  );
}

export default function ChatPanel({ open, onClose, onActions, client = defaultApi }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    client
      .getChat()
      .then((r) => {
        if (!cancelled) setMessages(r.messages ?? []);
      })
      .catch((e: unknown) => {
        if (!cancelled) setHistoryError(e instanceof ApiError ? e.detail : "Couldn't load chat history.");
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, sending, open]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    const userMsg: ChatMessage = { role: "user", content: text, actions: null, created_at: new Date().toISOString() };
    setMessages((m) => [...m, userMsg]);
    setDraft("");
    setSending(true);
    setError(null);
    try {
      const reply = await client.sendChat(text);
      setMessages((m) => [...m, reply]);
      const a = reply.actions;
      if (a && ((a.trades?.length ?? 0) > 0 || (a.watchlist_changes?.length ?? 0) > 0)) onActions?.(a);
    } catch (err) {
      // The backend stores nothing on failure, so drop the optimistic message and restore the draft.
      setMessages((m) => m.filter((x) => x !== userMsg));
      setDraft(text);
      setError(err instanceof ApiError ? err.detail : "The assistant didn't respond. Try again.");
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <aside
      id="chat-panel"
      data-testid="chat-panel"
      aria-label="AI assistant"
      hidden={!open}
      className="flex min-h-0 w-full flex-col border border-rule bg-panel"
    >
      <header className="flex h-7 shrink-0 items-center justify-between border-b border-rule px-3">
        <h2 className="w-cond text-[12px] font-semibold tracking-wide text-bright">FinAlly assistant</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close assistant"
          data-testid="chat-close"
          className="flex h-5 w-5 items-center justify-center text-dim hover:text-bright"
        >
          <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3" data-testid="chat-messages" aria-live="polite">
        {messages.length === 0 && !sending ? (
          <div className="text-[12px] leading-relaxed text-dim" data-testid="chat-empty">
            <p className="text-text">Ask about your portfolio, or tell FinAlly what to trade.</p>
            <p className="mt-2">Try “How concentrated am I?” or “Buy 5 NVDA and add PYPL to my watchlist.”</p>
          </div>
        ) : null}
        {historyError ? <p className="text-[12px] text-down">{historyError}</p> : null}
        {messages.map((m, i) => (
          <div
            key={`${m.created_at}-${i}`}
            data-testid="chat-message"
            data-role={m.role}
            className={m.role === "user" ? "ml-8 flex justify-end" : "mr-4"}
          >
            <div
              className={
                m.role === "user"
                  ? "rounded-sm bg-blue/15 px-2.5 py-1.5 text-[13px] text-bright"
                  : "border-l-2 border-accent pl-2.5 text-[13px] leading-relaxed text-text"
              }
            >
              <p className="whitespace-pre-wrap" data-testid="chat-message-content">
                {m.content}
              </p>
              {m.role === "assistant" ? <ActionList actions={m.actions} /> : null}
            </div>
          </div>
        ))}
        {sending ? (
          <div className="typing flex items-center gap-1 pl-3 text-[18px] leading-none text-accent" data-testid="chat-loading" role="status" aria-label="FinAlly is thinking">
            <span>•</span>
            <span>•</span>
            <span>•</span>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={send} className="shrink-0 border-t border-rule p-2">
        {error ? (
          <p role="alert" data-testid="chat-error" className="mb-1.5 text-[12px] text-down">
            {error}
          </p>
        ) : null}
        <div className="flex items-end gap-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            placeholder="Message FinAlly"
            aria-label="Message FinAlly"
            data-testid="chat-input"
            className="min-w-0 flex-1 resize-none rounded-sm border border-rule-strong bg-ink px-2 py-1.5 text-[13px] text-bright placeholder:text-dim"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            data-testid="chat-send"
            className="rounded-sm bg-purple px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-purple-hi disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}
