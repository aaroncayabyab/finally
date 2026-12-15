"use client";

import ConnectionDot from "./ConnectionDot";
import { fmtPct, fmtSigned, fmtUsd, tone } from "@/lib/format";
import type { ConnectionState } from "@/lib/types";

interface HeaderProps {
  totalValue: number | null;
  cash: number | null;
  unrealizedPnl: number | null;
  costBasis: number | null;
  connection: ConnectionState;
  chatOpen: boolean;
  onToggleChat: () => void;
  onReset: () => void;
}

const toneText = { up: "text-up", down: "text-down", flat: "text-dim" } as const;

export default function Header({
  totalValue,
  cash,
  unrealizedPnl,
  costBasis,
  connection,
  chatOpen,
  onToggleChat,
  onReset,
}: HeaderProps) {
  const pnlPct = unrealizedPnl != null && costBasis ? (unrealizedPnl / costBasis) * 100 : null;
  const t = tone(unrealizedPnl);
  return (
    <header className="flex h-14 shrink-0 items-center gap-6 border-b border-rule bg-panel px-4" data-testid="header">
      <div className="flex items-center gap-2">
        <span aria-hidden className="block h-5 w-1.5 bg-accent" />
        <h1 className="w-wide text-[17px] font-extrabold tracking-tight text-bright">FinAlly</h1>
      </div>

      <div className="flex items-baseline gap-3 border-l border-rule pl-6">
        <span className="w-cond text-[11px] text-dim">Total value</span>
        <span data-testid="header-total-value" className="w-wide num text-[24px] leading-none font-bold text-accent">
          {fmtUsd(totalValue)}
        </span>
        <span data-testid="header-unrealized-pnl" className={`num text-[12px] ${toneText[t]}`}>
          {fmtSigned(unrealizedPnl)} {pnlPct != null ? `(${fmtPct(pnlPct)})` : ""}
        </span>
      </div>

      <div className="flex items-baseline gap-2">
        <span className="w-cond text-[11px] text-dim">Cash</span>
        <span data-testid="header-cash" className="num w-semi text-[15px] font-semibold text-bright">
          {fmtUsd(cash)}
        </span>
      </div>

      <div className="ml-auto flex items-center gap-4">
        <ConnectionDot state={connection} />
        <button
          type="button"
          onClick={onReset}
          data-testid="reset-button"
          className="rounded-sm border border-rule-strong px-2.5 py-1 text-[12px] text-text hover:border-down hover:text-down"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={onToggleChat}
          aria-expanded={chatOpen}
          aria-controls="chat-panel"
          data-testid="chat-toggle"
          className={`rounded-sm border px-2.5 py-1 text-[12px] font-semibold ${
            chatOpen ? "border-blue bg-blue/15 text-blue" : "border-rule-strong text-text hover:border-blue hover:text-blue"
          }`}
        >
          {chatOpen ? "Hide assistant" : "Ask FinAlly"}
        </button>
      </div>
    </header>
  );
}
