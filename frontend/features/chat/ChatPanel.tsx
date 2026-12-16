// frontend/features/chat/ChatPanel.tsx
// The AI chat panel (PLAN.md §10 "AI chat panel"; 03-UI-SPEC "Message list", "Receipts",
// "Composer"): the conversation as a polite log, one receipt per executed or failed action, and a
// composer that sends through the chat store. Every server string (assistant text, echoed user
// text, action errors) renders as plain React text, never as HTML (T-03-03).
"use client";

import { Check, Loader2, SendHorizontal, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";

import { Button } from "@/components/Button";
import { Panel } from "@/components/Panel";
import type { TradeAction, WatchlistAction } from "@/lib/api/types";
import { type ChatItem, sendChat, useChatItems, useChatPending } from "@/lib/chat/chatStore";
import { cn } from "@/lib/cn";
import { formatPrice, formatQty } from "@/lib/format";

type Receipt = {
  kind: "trade" | "watchlist";
  ticker: string;
  status: "executed" | "failed";
  phrase: string;
  error: string | null;
};

/** 03-UI-SPEC Copywriting Contract: past tense when executed, the request when failed. */
function tradePhrase(t: TradeAction): string {
  const qty = formatQty(t.quantity);
  if (t.status === "failed") return `${t.side === "buy" ? "Buy" : "Sell"} ${qty} ${t.ticker}`;
  const at = t.price === null ? "" : ` at ${formatPrice(t.price)}`;
  return `${t.side === "buy" ? "Bought" : "Sold"} ${qty} ${t.ticker}${at}`;
}

function watchlistPhrase(w: WatchlistAction): string {
  const executed = w.status === "executed";
  if (w.action === "add") return `${executed ? "Added" : "Add"} ${w.ticker} to watchlist`;
  return `${executed ? "Removed" : "Remove"} ${w.ticker} from watchlist`;
}

/** Execution order (PLAN.md §9): every watchlist change, then every trade. */
function receiptsOf(it: ChatItem): Receipt[] {
  const actions = it.message.actions;
  if (it.message.role !== "assistant" || actions === null) return [];
  return [
    ...actions.watchlist_changes.map((w) => ({
      kind: "watchlist" as const,
      ticker: w.ticker,
      status: w.status,
      phrase: watchlistPhrase(w),
      error: w.error,
    })),
    ...actions.trades.map((t) => ({
      kind: "trade" as const,
      ticker: t.ticker,
      status: t.status,
      phrase: tradePhrase(t),
      error: t.error,
    })),
  ];
}

function ReceiptRow({ receipt }: { receipt: Receipt }) {
  const executed = receipt.status === "executed";
  return (
    <li
      data-testid="chat-receipt"
      data-kind={receipt.kind}
      data-status={receipt.status}
      data-ticker={receipt.ticker}
      className="flex min-h-9 flex-col justify-center rounded-md border border-border px-3 py-2"
    >
      <div className="flex items-center gap-2">
        {executed ? (
          <Check aria-hidden="true" className="size-4 shrink-0 text-up" />
        ) : (
          <X aria-hidden="true" className="size-4 shrink-0 text-down" />
        )}
        <span title={receipt.phrase} className="min-w-0 flex-1 truncate text-sm text-ink">
          {receipt.phrase}
        </span>
        <span className={cn("shrink-0 text-xs", executed ? "text-up" : "text-down")}>
          {executed ? "Executed" : "Failed"}
        </span>
      </div>
      {!executed && receipt.error !== null && (
        <p className="pl-6 text-xs text-down">{receipt.error}</p>
      )}
    </li>
  );
}

function Message({ it }: { it: ChatItem }) {
  const isUser = it.message.role === "user";
  const receipts = receiptsOf(it);
  return (
    <div
      data-testid="chat-message"
      data-role={it.message.role}
      data-status={it.status}
      className={cn("flex flex-col gap-1", isUser ? "items-end" : "items-start")}
    >
      <p
        className={cn(
          "text-sm leading-[1.5] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]",
          isUser && "max-w-[85%] rounded-lg rounded-br-sm bg-raised px-3 py-2",
          isUser && it.status === "failed" && "border border-down",
        )}
      >
        {it.message.content}
      </p>
      {receipts.length > 0 && (
        <ul aria-label="Actions" className="mt-1 flex w-full flex-col gap-1">
          {receipts.map((receipt, i) => (
            <ReceiptRow key={i} receipt={receipt} />
          ))}
        </ul>
      )}
      {it.status === "failed" && it.error !== null && (
        <p data-testid="chat-error" role="alert" className="text-xs text-down">
          {it.error}
        </p>
      )}
    </div>
  );
}

export function ChatPanel({ headerAction }: { headerAction?: ReactNode }) {
  const items = useChatItems();
  const pending = useChatPending();
  const [text, setText] = useState("");
  const canSend = text.trim() !== "" && !pending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    const message = text;
    setText("");
    void sendChat(message);
  }

  return (
    <Panel
      title="FinAlly AI"
      flush
      testId="chat-panel"
      actions={headerAction}
      className="h-full lg:w-[360px]"
      bodyClassName="flex flex-col"
    >
      {/* Always mounted, so the live region exists before the first message arrives. */}
      <div
        data-testid="chat-log"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversation with FinAlly"
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
      >
        {items.map((it) => (
          <Message key={it.id} it={it} />
        ))}
        {pending && (
          <div data-testid="chat-loading" className="flex items-center gap-2 text-sm text-ink-muted">
            <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
            FinAlly is thinking…
          </div>
        )}
      </div>
      <form onSubmit={submit} className="flex shrink-0 items-end gap-2 border-t border-border p-4">
        <textarea
          data-testid="chat-input"
          aria-label="Message FinAlly"
          placeholder="Ask FinAlly or tell it to trade…"
          rows={1}
          // The server's 2000-character cap; maxLength counts UTF-16 units, so never looser.
          maxLength={2000}
          enterKeyHint="send"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={cn(
            "max-h-[120px] min-h-10 min-w-0 flex-1 resize-none rounded-md border border-border",
            "bg-raised px-3 py-2 text-sm leading-5 text-ink placeholder:text-ink-faint",
            "transition-[border-color,box-shadow] duration-(--motion-fast) ease-out",
            "enabled:hover:border-border-strong focus:border-primary focus:focus-glow",
          )}
        />
        <Button
          type="submit"
          variant="submit"
          size="lg"
          data-testid="chat-send"
          aria-label="Send message"
          icon={<SendHorizontal aria-hidden="true" />}
          disabled={!canSend}
          className="w-24"
        >
          Send
        </Button>
      </form>
    </Panel>
  );
}
