// frontend/features/chat/Receipt.tsx
// Receipts (03-UI-SPEC "Receipts", CHATUI-03): one non-interactive row per executed or failed
// action of an assistant reply, in execution order (every watchlist change, then every trade;
// PLAN.md §9). Status is always a word plus an icon, never color alone. Server strings (tickers,
// error reasons) render as plain React text (T-03-18).
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

import type { ChatActions, TradeAction, WatchlistAction } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatPrice, formatQty } from "@/lib/format";

export type ReceiptAction =
  | { kind: "trade"; action: TradeAction }
  | { kind: "watchlist"; action: WatchlistAction };

/** The phrase in pieces, so the ticker and numbers can be styled while the text stays the same. */
type PhrasePart = { text: string; role?: "ticker" | "number" };

/** 03-UI-SPEC Copywriting Contract: past tense when executed, the request itself when failed. */
function phraseParts(receipt: ReceiptAction): PhrasePart[] {
  const executed = receipt.action.status === "executed";
  if (receipt.kind === "watchlist") {
    const { action, ticker } = receipt.action;
    const verb =
      action === "add" ? (executed ? "Added" : "Add") : executed ? "Removed" : "Remove";
    return [
      { text: `${verb} ` },
      { text: ticker, role: "ticker" },
      { text: action === "add" ? " to watchlist" : " from watchlist" },
    ];
  }
  const { side, quantity, price, ticker } = receipt.action;
  const verb = side === "buy" ? (executed ? "Bought" : "Buy") : executed ? "Sold" : "Sell";
  const parts: PhrasePart[] = [
    { text: `${verb} ` },
    { text: formatQty(quantity), role: "number" },
    { text: " " },
    { text: ticker, role: "ticker" },
  ];
  // A failed trade names the request only; an executed one without a fill price drops "at …".
  if (executed && price !== null) {
    parts.push({ text: " at " }, { text: formatPrice(price), role: "number" });
  }
  return parts;
}

/** The receipt's action phrase as plain text: "Bought 10 NVDA at $812.40", "Add PYPL to watchlist". */
export function receiptPhrase(receipt: ReceiptAction): string {
  return phraseParts(receipt)
    .map((part) => part.text)
    .join("");
}

export function Receipt({ receipt }: { receipt: ReceiptAction }) {
  const { status, ticker, error } = receipt.action;
  const executed = status === "executed";
  const phrase = receiptPhrase(receipt);
  return (
    <li
      data-testid="chat-receipt"
      data-kind={receipt.kind}
      data-status={status}
      data-ticker={ticker}
      className="flex min-h-9 flex-col justify-center gap-1 rounded-md border border-border px-3 py-2"
    >
      <div className="flex items-center gap-2">
        {executed ? (
          <Check aria-hidden="true" className="size-4 shrink-0 text-up" />
        ) : (
          <X aria-hidden="true" className="size-4 shrink-0 text-down" />
        )}
        <span title={phrase} className="min-w-0 flex-1 truncate text-sm leading-5 text-ink">
          {phraseParts(receipt).map((part, i) => (
            <PhraseText key={i} part={part} />
          ))}
        </span>
        <span
          className={cn("shrink-0 text-xs leading-4", executed ? "text-up" : "text-down")}
        >
          {executed ? "Executed" : "Failed"}
        </span>
      </div>
      {!executed && error !== null && (
        <p className="pl-6 text-xs leading-4 text-down [overflow-wrap:anywhere]">{error}</p>
      )}
    </li>
  );
}

function PhraseText({ part }: { part: PhrasePart }): ReactNode {
  if (part.role === "ticker") return <span className="font-mono font-semibold">{part.text}</span>;
  if (part.role === "number") return <span className="tabular-nums">{part.text}</span>;
  return part.text;
}

/** Execution order: every watchlist change, then every trade, each as the reply listed them. */
export function receiptsOf(actions: ChatActions | null): ReceiptAction[] {
  if (actions === null) return [];
  return [
    ...actions.watchlist_changes.map((action) => ({ kind: "watchlist" as const, action })),
    ...actions.trades.map((action) => ({ kind: "trade" as const, action })),
  ];
}

/** The receipt block under an assistant reply; nothing at all when the reply has no actions. */
export function ReceiptList({
  actions,
  className,
}: {
  actions: ChatActions | null;
  className?: string;
}) {
  const receipts = receiptsOf(actions);
  if (receipts.length === 0) return null;
  return (
    <ul aria-label="Actions" className={cn("flex w-full flex-col gap-1", className)}>
      {receipts.map((receipt, i) => (
        <Receipt key={`${receipt.kind}-${i}`} receipt={receipt} />
      ))}
    </ul>
  );
}
