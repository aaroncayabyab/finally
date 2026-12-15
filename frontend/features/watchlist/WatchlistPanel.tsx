// frontend/features/watchlist/WatchlistPanel.tsx
// The watchlist (02-UI-SPEC "Watchlist panel"; MKT-01 to MKT-04): rows in GET /api/watchlist
// order (insertion and seed order, never the stream's alphabetical order), an add form pinned
// under the header, remove with selection hand-off, and per-row live prices. The panel itself
// subscribes to no prices, so a tick re-renders only the rows whose ticker changed (UI-03).
"use client";

import { useCallback, useMemo, useState } from "react";

import { PanelState, Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import {
  accountStore,
  refreshWatchlist,
  usePortfolioResource,
  useWatchlistResource,
} from "@/lib/account/accountStore";
import { removeTicker } from "@/lib/account/actions";
import { cn } from "@/lib/cn";
import {
  moveSelection,
  selectionAfterRemoval,
  selectionStore,
  selectTicker,
  useSelected,
} from "@/lib/ui/selectionStore";

import { AddTickerForm, type WatchlistMessage } from "./AddTickerForm";
import { WatchlistRow } from "./WatchlistRow";

const SKELETON_ROWS = 10;
const LOAD_ERROR = "Couldn't load your watchlist. Check that the server is running, then retry.";

/** The row to glow and a counter, so a repeat request for the same row restarts the glow. */
type Highlight = { ticker: string; seq: number };

function SkeletonRows() {
  return (
    <div aria-hidden="true">
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <div
          key={i}
          data-testid="watchlist-skeleton-row"
          className="flex h-13 items-center gap-2 border-b border-border px-3"
        >
          <span className="min-w-16 flex-1">
            <Skeleton className="h-3.5 w-10" />
          </span>
          <Skeleton className="h-6 w-18" />
          <span className="flex w-24 justify-end">
            <Skeleton className="h-3.5 w-16" />
          </span>
          <span className="w-6" />
        </div>
      ))}
    </div>
  );
}

export function WatchlistPanel({ className }: { className?: string } = {}) {
  const watchlist = useWatchlistResource();
  const portfolio = usePortfolioResource();
  const selected = useSelected();

  const [message, setMessage] = useState<WatchlistMessage | null>(null);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(() => new Set());

  const entries = watchlist.data;
  const tickers = useMemo(() => entries?.map((e) => e.ticker) ?? null, [entries]);
  const held = useMemo(
    () => new Set(portfolio.data?.positions.map((p) => p.ticker) ?? []),
    [portfolio.data],
  );

  const onHighlight = useCallback((ticker: string) => {
    setHighlight((h) => ({ ticker, seq: (h?.seq ?? 0) + 1 }));
  }, []);

  const onHighlightEnd = useCallback((ticker: string) => {
    setHighlight((h) => (h?.ticker === ticker ? null : h));
  }, []);

  const onRemove = useCallback(async (ticker: string) => {
    setRemoving((s) => new Set(s).add(ticker));
    // Decide where the selection goes from the order the user is looking at, before the
    // refetch replaces it.
    const { watchlist: wl, portfolio: pf } = accountStore.getState();
    const order = wl.data?.map((e) => e.ticker) ?? [];
    const positions = pf.data?.positions.map((p) => p.ticker) ?? [];
    const next = selectionAfterRemoval(order, ticker, selectionStore.getState().selected, positions);
    try {
      await removeTicker(ticker); // a 404 (removed concurrently) counts as removed
      if (selectionStore.getState().selected === ticker) moveSelection(next);
    } catch {
      setMessage({ kind: "error", text: `Couldn't remove ${ticker}. Try again.` });
    } finally {
      setRemoving((s) => {
        const rest = new Set(s);
        rest.delete(ticker);
        return rest;
      });
    }
  }, []);

  const handleRemove = useCallback((ticker: string) => void onRemove(ticker), [onRemove]);

  let body;
  if (entries == null) {
    body =
      watchlist.status === "error" ? (
        <PanelState
          heading={LOAD_ERROR}
          action={{ label: "Retry", onClick: () => void refreshWatchlist() }}
        />
      ) : (
        <SkeletonRows />
      );
  } else if (entries.length === 0) {
    body = (
      <PanelState
        heading="Your watchlist is empty"
        body="Add a ticker above to start streaming its price."
      />
    );
  } else {
    body = entries.map((entry) => {
      const isHighlighted = highlight?.ticker === entry.ticker;
      return (
        <WatchlistRow
          key={entry.ticker}
          entry={entry}
          selected={selected === entry.ticker}
          highlighted={isHighlighted}
          highlightSeq={isHighlighted ? highlight.seq : 0}
          held={held.has(entry.ticker)}
          removing={removing.has(entry.ticker)}
          onSelect={selectTicker}
          onRemove={handleRemove}
          onHighlightEnd={onHighlightEnd}
        />
      );
    });
  }

  return (
    <Panel
      title="Watchlist"
      count={entries?.length}
      testId="watchlist"
      flush
      className={cn("h-full", className)}
      bodyClassName="flex flex-col"
    >
      <AddTickerForm
        tickers={tickers}
        message={message}
        onMessage={setMessage}
        onHighlight={onHighlight}
      />
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">{body}</div>
    </Panel>
  );
}
