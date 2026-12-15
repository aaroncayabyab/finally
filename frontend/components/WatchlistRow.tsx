"use client";

import { memo } from "react";
import Sparkline from "./Sparkline";
import { useFlash } from "./useFlash";
import { changePercent } from "@/lib/portfolio";
import { fmtPct, fmtPrice, tone } from "@/lib/format";
import type { PricePoint } from "@/lib/priceStore";

interface WatchlistRowProps {
  ticker: string;
  price: number | null;
  reference: number | null;
  points: PricePoint[];
  selected: boolean;
  onSelect: (ticker: string) => void;
  onRemove: (ticker: string) => void;
  removing?: boolean;
}

const toneText = { up: "text-up", down: "text-down", flat: "text-dim" } as const;

function WatchlistRow({ ticker, price, reference, points, selected, onSelect, onRemove, removing }: WatchlistRowProps) {
  const flash = useFlash(price);
  const pct = changePercent(price, reference);
  const t = tone(pct);

  return (
    <li
      data-testid={`watchlist-row-${ticker}`}
      data-selected={selected}
      className={`group relative grid cursor-pointer grid-cols-[1fr_auto] items-center gap-x-2 border-b border-rule/70 py-1.5 pr-2 pl-3 hover:bg-raised ${
        selected ? "bg-raised" : ""
      }`}
      onClick={() => onSelect(ticker)}
    >
      {selected ? <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-accent" /> : null}
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <button
          type="button"
          className={`w-semi text-left text-[13px] font-semibold ${selected ? "text-accent" : "text-bright"}`}
          aria-pressed={selected}
          aria-label={`Show ${ticker} chart`}
          data-testid={`watchlist-select-${ticker}`}
        >
          {ticker}
        </button>
        <span
          key={flash?.n ?? 0}
          data-testid={`price-${ticker}`}
          data-flash={flash?.dir ?? "none"}
          className={`num rounded-sm px-1 text-[13px] font-medium text-bright ${flash ? `flash-${flash.dir}` : ""}`}
        >
          {fmtPrice(price)}
        </span>
      </div>
      <button
        type="button"
        aria-label={`Remove ${ticker} from watchlist`}
        data-testid={`watchlist-remove-${ticker}`}
        disabled={removing}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(ticker);
        }}
        className="row-span-2 flex h-5 w-5 items-center justify-center rounded-sm text-dim opacity-40 group-hover:opacity-100 hover:bg-down/20 hover:text-down focus-visible:opacity-100 disabled:opacity-20"
      >
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      <div className="flex items-center justify-between gap-2">
        <Sparkline points={points} baseline={reference} />
        <span data-testid={`change-${ticker}`} className={`num w-cond text-[12px] ${toneText[t]}`}>
          {fmtPct(pct)}
        </span>
      </div>
    </li>
  );
}

export default memo(WatchlistRow);
