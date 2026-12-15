// frontend/features/watchlist/WatchlistRow.tsx
// One watchlist row bound to one ticker (02-UI-SPEC "Watchlist panel"). Memoized with stable
// callbacks from the panel and subscribed to its own price, so a 2 Hz event re-renders only
// the rows whose ticker changed (UI-03). The whole row selects (MKT-04); the remove control
// never does.
"use client";

import { X } from "lucide-react";
import {
  memo,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { IconButton } from "@/components/Button";
import { ChangeChip } from "@/components/ChangeChip";
import { FlashPrice } from "@/components/FlashPrice";
import { Sparkline } from "@/components/Sparkline";
import type { WatchlistEntry } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { usePrice } from "@/lib/market/marketStore";

const HIGHLIGHT = "highlight-accent";

export type WatchlistRowProps = {
  entry: WatchlistEntry;
  selected: boolean;
  /** Shows the 1.5 s accent glow (a new or duplicate add). */
  highlighted: boolean;
  /** Changes on every highlight request, so a repeat highlight restarts the glow. */
  highlightSeq: number;
  /** The ticker is held, so its price keeps streaming after removal. */
  held: boolean;
  /** A removal of this ticker is in flight. */
  removing: boolean;
  onSelect: (ticker: string) => void;
  onRemove: (ticker: string) => void;
  onHighlightEnd: (ticker: string) => void;
};

export const WatchlistRow = memo(function WatchlistRow({
  entry,
  selected,
  highlighted,
  highlightSeq,
  held,
  removing,
  onSelect,
  onRemove,
  onHighlightEnd,
}: WatchlistRowProps) {
  const { ticker } = entry;
  const live = usePrice(ticker);
  const price = live?.price ?? entry.price;
  const reference = live?.reference_price ?? entry.reference_price;
  const el = useRef<HTMLDivElement>(null);

  // Restart the glow on a repeat request (remove, reflow, add), as FlashPrice does.
  useLayoutEffect(() => {
    const node = el.current;
    if (node === null || !highlighted) return;
    node.classList.remove(HIGHLIGHT);
    void node.offsetWidth;
    node.classList.add(HIGHLIGHT);
  }, [highlighted, highlightSeq]);

  // The glow ends with its own animation; price flashes inside the row bubble here and are
  // ignored because their target is the price cell.
  useLayoutEffect(() => {
    const node = el.current;
    if (node === null) return;
    const end = (e: Event) => {
      if (e.target === node) onHighlightEnd(ticker);
    };
    node.addEventListener("animationend", end);
    return () => node.removeEventListener("animationend", end);
  }, [ticker, onHighlightEnd]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return; // keys on the remove button are its own
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(ticker);
    }
  };

  const remove = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onRemove(ticker);
  };

  return (
    <div
      ref={el}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      data-testid={`watchlist-row-${ticker}`}
      data-selected={selected ? "true" : "false"}
      onClick={() => onSelect(ticker)}
      onKeyDown={onKeyDown}
      className={cn(
        "group relative flex h-13 shrink-0 cursor-pointer items-center gap-2 border-b border-border px-3",
        "transition-colors duration-(--motion-fast) ease-out hover:bg-raised",
        "focus-visible:focus-glow outline-none",
        selected && "glow-selected bg-raised",
        highlighted && HIGHLIGHT,
      )}
    >
      {selected && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
      )}
      <span
        title={ticker}
        className="min-w-16 flex-1 truncate font-mono text-sm leading-5 font-semibold text-ink"
      >
        {ticker}
      </span>
      <Sparkline ticker={ticker} />
      <span className="flex w-24 shrink-0 flex-col items-end">
        <FlashPrice
          price={price}
          testId={`price-${ticker}`}
          className="px-1 text-sm leading-5 font-semibold text-ink"
        />
        <ChangeChip
          price={price}
          reference={reference}
          nullLabel="Awaiting price"
          testId={`change-${ticker}`}
          className="px-1"
        />
      </span>
      <IconButton
        icon={<X aria-hidden="true" />}
        aria-label={`Remove ${ticker} from watchlist`}
        title={held ? `You hold ${ticker}, so its price keeps streaming.` : undefined}
        data-testid={`watchlist-remove-${ticker}`}
        disabled={removing}
        onClick={remove}
        className={cn(
          "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
          "pointer-coarse:opacity-100",
        )}
      />
    </div>
  );
});
