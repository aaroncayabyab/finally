// frontend/features/positions/PositionsTable.tsx
// The positions panel (02-UI-SPEC "Positions table", PFUI-03): every holding in server order,
// valued at live SSE prices in the browser (useLivePortfolio, shared with the header and heatmap
// so they always agree). Prices update in place without flashes. A row click selects its ticker
// (MKT-04), which also prefills the trade bar through selectSeq. After a chat action the row
// glows with an accent tint on its cells (03-UI-SPEC "AI did this highlight", CHATUI-05).
"use client";

import { useRef } from "react";

import { Panel, PanelState } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useGlow } from "@/hooks/useGlow";
import { useLivePortfolio } from "@/hooks/useLivePortfolio";
import { refreshPortfolio, usePortfolioResource } from "@/lib/account/accountStore";
import { cn } from "@/lib/cn";
import {
  DASH,
  formatPrice,
  formatQty,
  formatSignedMoney,
  formatSignedPct,
  type Sign,
  signOf,
  withGlyph,
} from "@/lib/format";
import type { LivePosition } from "@/lib/portfolio/derive";
import type { HighlightSource } from "@/lib/ui/highlightStore";
import { selectTicker, useSelected } from "@/lib/ui/selectionStore";

const SKELETON_ROWS = 3;

const PORTFOLIO_LOAD_ERROR =
  "Couldn't load your portfolio. Check that the server is running, then retry.";
const POSITIONS_EMPTY_HEADING = "No positions yet";
const POSITIONS_EMPTY_BODY =
  "Buy shares from the trade bar to open your first position. Or ask FinAlly.";

/** The AI glow tints the cells: box-shadow on a <tr> does not paint reliably (Pitfall 12). */
const GLOW = "highlight-accent-fill";
const GLOW_SOURCES: readonly HighlightSource[] = ["ai"];
/** Module level, so useGlow sees a stable function. */
const rowCells = (row: Element): Element[] => Array.from(row.children);

const SIGN_INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink",
};

const COLUMNS = ["Ticker", "Qty", "Avg cost", "Price", "Unrealized P&L", "% Change"] as const;

function SkeletonRow() {
  return (
    <div className="flex h-9 items-center gap-3 border-b border-border px-3">
      <Skeleton className="h-3.5 w-12" />
      <Skeleton className="ml-auto h-3.5 w-12" />
      <Skeleton className="h-3.5 w-16" />
      <Skeleton className="h-3.5 w-16" />
      <Skeleton className="h-3.5 w-16" />
    </div>
  );
}

/** A right-aligned numeric cell; null text renders a muted em dash. */
function NumCell({
  text,
  className,
  glow,
}: {
  text: string | null;
  className?: string;
  /** The row's glow class while it is active, kept here so a recolor never drops it. */
  glow?: string | false;
}) {
  const missing = text === null || text === DASH;
  return (
    <td
      className={cn(
        "px-3 text-right whitespace-nowrap tabular-nums",
        missing ? "text-ink-muted" : className,
        glow,
      )}
    >
      {missing ? DASH : text}
    </td>
  );
}

function PositionRow({ position, selected }: { position: LivePosition; selected: boolean }) {
  const { ticker, pnl, pnlPct } = position;
  const pnlSign = signOf(pnl);
  const pctSign = signOf(pnlPct);
  const el = useRef<HTMLTableRowElement>(null);
  const active = useGlow({
    ref: el,
    ticker,
    className: GLOW,
    sources: GLOW_SOURCES,
    targets: rowCells,
  });
  const glow = active !== undefined && GLOW;
  return (
    <tr
      ref={el}
      data-testid={`position-row-${ticker}`}
      data-selected={selected ? "true" : "false"}
      data-highlight={active?.source}
      onClick={() => selectTicker(ticker)}
      className={cn(
        "h-9 cursor-pointer border-b border-border text-sm leading-5 text-ink",
        "transition-colors duration-(--motion-fast) ease-out hover:bg-raised",
        selected && "glow-selected bg-raised",
      )}
    >
      <td className={cn("relative px-3 text-left", glow)}>
        {selected && (
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
        )}
        {/* A real button so keyboard users can select; the row click covers pointer users. */}
        <button
          type="button"
          aria-pressed={selected}
          onClick={(e) => {
            e.stopPropagation(); // one selection per click, not one from the row as well
            selectTicker(ticker);
          }}
          className="min-w-16 rounded-sm text-left font-mono font-semibold whitespace-nowrap text-ink outline-none focus-visible:focus-glow"
        >
          {ticker}
        </button>
      </td>
      <NumCell text={formatQty(position.quantity)} glow={glow} />
      <NumCell text={formatPrice(position.avg_cost)} glow={glow} />
      <NumCell text={position.price === null ? null : formatPrice(position.price)} glow={glow} />
      <NumCell
        text={pnl === null ? null : withGlyph(formatSignedMoney(pnl), pnlSign)}
        className={SIGN_INK[pnlSign]}
        glow={glow}
      />
      <NumCell
        text={pnlPct === null ? null : withGlyph(formatSignedPct(pnlPct), pctSign)}
        className={SIGN_INK[pctSign]}
        glow={glow}
      />
    </tr>
  );
}

export function PositionsTable() {
  const resource = usePortfolioResource();
  const live = useLivePortfolio();
  const selected = useSelected();

  const positions = live?.positions ?? null;
  const failed = resource.status === "error" && resource.data === null;

  let body;
  if (positions === null) {
    body = failed ? (
      <PanelState
        heading={PORTFOLIO_LOAD_ERROR}
        action={{ label: "Retry", onClick: () => void refreshPortfolio() }}
      />
    ) : (
      <div data-state="loading">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <SkeletonRow key={i} />
        ))}
      </div>
    );
  } else if (positions.length === 0) {
    body = <PanelState heading={POSITIONS_EMPTY_HEADING} body={POSITIONS_EMPTY_BODY} />;
  } else {
    body = (
      // Scrolls vertically past ten rows under the sticky header, and horizontally on narrow
      // widths, inside the panel (UI-SPEC "positions overflow").
      <div className="max-h-[392px] overflow-auto">
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="h-8">
              {COLUMNS.map((label, i) => (
                <th
                  key={label}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-10 bg-raised px-3 text-xs leading-4 font-semibold whitespace-nowrap text-ink-muted",
                    i === 0 ? "text-left" : "text-right",
                  )}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <PositionRow key={p.ticker} position={p} selected={p.ticker === selected} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <Panel
      title="Positions"
      count={positions?.length}
      testId="positions-table"
      flush
      className="min-h-[216px]"
    >
      {body}
    </Panel>
  );
}
