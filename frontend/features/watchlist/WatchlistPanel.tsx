// frontend/features/watchlist/WatchlistPanel.tsx
// Watched tickers in GET /api/watchlist order (never SSE order, which is alphabetical), each
// row bound to its own live price so only changed tickers re-render (UI-03).
"use client";

import { memo } from "react";

import { useWatchlistResource } from "@/lib/account/accountStore";
import type { WatchlistEntry } from "@/lib/api/types";
import { formatPrice } from "@/lib/format";
import { usePrice } from "@/lib/market/marketStore";

const WatchlistRow = memo(function WatchlistRow({ entry }: { entry: WatchlistEntry }) {
  const live = usePrice(entry.ticker);
  return (
    <div
      data-testid={`watchlist-row-${entry.ticker}`}
      className="flex items-center justify-between border-b border-border px-3 py-2 text-sm"
    >
      <span className="font-medium">{entry.ticker}</span>
      <span data-testid={`price-${entry.ticker}`} className="font-mono tabular-nums">
        {formatPrice(live?.price ?? entry.price)}
      </span>
    </div>
  );
});

export function WatchlistPanel() {
  const watchlist = useWatchlistResource();
  const entries = watchlist.data ?? [];
  return (
    <section
      data-testid="watchlist"
      aria-label="Watchlist"
      className="rounded-md border border-border bg-panel"
    >
      <h2 className="border-b border-border px-3 py-2 text-xs font-medium uppercase tracking-wide text-ink-muted">
        Watchlist
      </h2>
      {entries.map((entry) => (
        <WatchlistRow key={entry.ticker} entry={entry} />
      ))}
    </section>
  );
}
