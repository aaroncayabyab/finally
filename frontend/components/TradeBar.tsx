"use client";

import { useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { fmtPrice, fmtQty } from "@/lib/format";
import { isValidTicker, normalizeTicker } from "@/lib/ticker";
import type { TradeResult } from "@/lib/types";

interface TradeBarProps {
  ticker: string;
  onTickerChange: (ticker: string) => void;
  onTrade: (ticker: string, quantity: number, side: "buy" | "sell") => Promise<TradeResult>;
}

type Status = { kind: "ok" | "error"; text: string } | null;

/** Validates PLAN §8 trade rules client-side: quantity > 0 with at most 4 decimals. */
export function validateTrade(ticker: string, qty: string): string | null {
  if (!isValidTicker(ticker)) return "Enter a valid ticker, like AAPL or BRK.B.";
  const n = Number(qty);
  if (!qty.trim() || !Number.isFinite(n) || n <= 0) return "Enter a quantity greater than 0.";
  if (!/^\d*(\.\d{0,4})?$/.test(qty.trim())) return "Quantity can have at most 4 decimal places.";
  return null;
}

export default function TradeBar({ ticker, onTickerChange, onTrade }: TradeBarProps) {
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState<"buy" | "sell" | null>(null);
  const [status, setStatus] = useState<Status>(null);

  const run = async (side: "buy" | "sell") => {
    const t = normalizeTicker(ticker);
    const problem = validateTrade(t, qty);
    if (problem) {
      setStatus({ kind: "error", text: problem });
      return;
    }
    setBusy(side);
    setStatus(null);
    try {
      const r = await onTrade(t, Number(qty), side);
      setStatus({
        kind: "ok",
        text: `${r.side === "buy" ? "Bought" : "Sold"} ${fmtQty(r.quantity)} ${r.ticker} at ${fmtPrice(r.price)}`,
      });
    } catch (e) {
      setStatus({ kind: "error", text: e instanceof ApiError ? e.detail : "Trade failed. Try again." });
    } finally {
      setBusy(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run("buy");
  };

  return (
    <form
      onSubmit={onSubmit}
      data-testid="trade-bar"
      aria-label="Trade"
      className="flex shrink-0 flex-wrap items-center gap-2 border border-rule bg-panel px-3 py-2"
    >
      <span className="w-cond mr-1 text-[12px] font-semibold text-bright">Market order</span>
      <label className="flex items-center gap-1.5 text-[11px] text-dim">
        Ticker
        <input
          value={ticker}
          onChange={(e) => onTickerChange(e.target.value.toUpperCase())}
          data-testid="trade-ticker"
          aria-label="Trade ticker"
          maxLength={8}
          className="w-semi w-20 rounded-sm border border-rule-strong bg-ink px-2 py-1 text-[13px] font-semibold text-bright uppercase"
        />
      </label>
      <label className="flex items-center gap-1.5 text-[11px] text-dim">
        Qty
        <input
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          inputMode="decimal"
          data-testid="trade-quantity"
          aria-label="Trade quantity"
          className="num w-24 rounded-sm border border-rule-strong bg-ink px-2 py-1 text-[13px] text-bright"
        />
      </label>
      <button
        type="submit"
        disabled={busy !== null}
        data-testid="trade-buy"
        className="rounded-sm bg-purple px-4 py-1 text-[13px] font-semibold text-white hover:bg-purple-hi disabled:opacity-50"
      >
        {busy === "buy" ? "Buying…" : "Buy"}
      </button>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => void run("sell")}
        data-testid="trade-sell"
        className="rounded-sm border border-purple-hi px-4 py-1 text-[13px] font-semibold text-bright hover:bg-purple/30 disabled:opacity-50"
      >
        {busy === "sell" ? "Selling…" : "Sell"}
      </button>
      {status ? (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          data-testid={status.kind === "error" ? "trade-error" : "trade-success"}
          className={`text-[12px] ${status.kind === "error" ? "text-down" : "text-up"}`}
        >
          {status.text}
        </p>
      ) : null}
    </form>
  );
}
