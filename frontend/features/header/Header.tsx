// frontend/features/header/Header.tsx
// The 64 px header (02-UI-SPEC "Header"): wordmark with the accent brand dot, the three account
// stats and the live connection pill. The stats are the portfolio valued at live SSE prices in
// the browser (UI-08, UI-04) and update in place with no animation. The right-hand group holds
// the status pill, the chat toggle (below 1280 px only; 03-UI-SPEC "Header chat toggle") and the
// Reset account button, which opens the confirmation dialog (UI-06). Below lg it wraps to two
// rows: brand, status, chat toggle and Reset on the first, the stats on the second.
"use client";

import { RotateCcw } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/Button";
import { Skeleton } from "@/components/Skeleton";
import { StatusDot } from "@/components/StatusDot";
import { ChatToggle } from "@/features/chat/ChatToggle";
import { ResetDialog } from "@/features/reset/ResetDialog";
import { useLivePortfolio } from "@/hooks/useLivePortfolio";
import { usePortfolioResource } from "@/lib/account/accountStore";
import { cn } from "@/lib/cn";
import {
  DASH,
  formatMoney,
  formatSignedMoney,
  formatSignedPct,
  type Sign,
  signOf,
  withGlyph,
} from "@/lib/format";
import { useConnStatus, useStreamReceived } from "@/lib/market/marketStore";

const SIGN_INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-muted",
};

/** What a stat shows: skeletons while loading, dashes when the portfolio failed to load. */
type StatMode = "loading" | "unavailable" | "live";

function Stat({
  label,
  mode,
  skeletonClassName,
  children,
}: {
  label: string;
  mode: StatMode;
  skeletonClassName: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs leading-4 whitespace-nowrap text-ink-muted">{label}</span>
      {mode === "loading" ? <Skeleton className={skeletonClassName} /> : children}
    </div>
  );
}

/** A muted em dash in place of a value that cannot be computed. */
function Dash({ className }: { className?: string }) {
  return <span className={cn("text-ink-muted", className)}>{DASH}</span>;
}

export function Header() {
  const status = useConnStatus();
  const resource = usePortfolioResource();
  const live = useLivePortfolio();
  // The stats need both inputs of the valuation: the portfolio and a delivered SSE event, even
  // an empty one.
  const received = useStreamReceived();
  const [resetOpen, setResetOpen] = useState(false);

  const mode: StatMode =
    live !== null && received
      ? "live"
      : resource.status === "error" && resource.data === null
        ? "unavailable" // the positions panel carries the error copy and Retry
        : "loading";
  const values = mode === "live" ? live : null;

  const total = values?.totalValue ?? null;
  const pnl = values?.unrealizedPnl ?? null;
  const pnlSign = signOf(pnl);
  const pctSign = signOf(values?.unrealizedPnlPct ?? null);

  return (
    <>
      <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-8 gap-y-3 border-b border-border bg-panel px-4 py-3 lg:h-16 lg:flex-nowrap lg:py-0">
        <h1 className="flex shrink-0 items-baseline gap-0.5 text-xl leading-7 font-semibold text-ink">
          FinAlly
          {/* Accent use 1 of the UI-SPEC reserved list: the brand mark. */}
          <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
        </h1>
        <div className="order-last flex w-full items-center gap-8 lg:order-none lg:w-auto">
          <Stat label="Portfolio value" mode={mode} skeletonClassName="h-7 w-[120px]">
            <span
              data-testid="header-total"
              className={cn(
                "text-[28px] leading-9 font-semibold whitespace-nowrap tabular-nums",
                total === null ? "text-ink-muted" : "text-ink",
              )}
            >
              {formatMoney(total)}
            </span>
          </Stat>
          <Stat label="Cash" mode={mode} skeletonClassName="h-5 w-20">
            <span
              data-testid="header-cash"
              className="text-xl leading-7 font-semibold whitespace-nowrap text-ink tabular-nums"
            >
              {values ? formatMoney(values.cash) : <Dash />}
            </span>
          </Stat>
          <Stat label="Unrealized P&L" mode={mode} skeletonClassName="h-5 w-20">
            <span
              data-testid="header-pnl"
              className="flex items-baseline gap-2 whitespace-nowrap tabular-nums"
            >
              {pnl === null ? (
                <Dash className="text-xl leading-7 font-semibold" />
              ) : (
                <>
                  <span className={cn("text-xl leading-7 font-semibold", SIGN_INK[pnlSign])}>
                    {withGlyph(formatSignedMoney(pnl), pnlSign)}
                  </span>
                  {/* Total P&L over total cost basis (flagged assumption A2, plan 02-03). */}
                  <span className={cn("text-xs leading-4", SIGN_INK[pctSign])}>
                    {withGlyph(formatSignedPct(values?.unrealizedPnlPct ?? null), pctSign)}
                  </span>
                </>
              )}
            </span>
          </Stat>
        </div>
        {/* Right-aligned group: the status pill, the chat toggle, then the Reset button. */}
        <div className="ml-auto flex shrink-0 items-center gap-4">
          <StatusDot status={status} />
          <ChatToggle />
          <Button
            variant="ghost"
            icon={<RotateCcw aria-hidden="true" />}
            data-testid="reset-button"
            className="enabled:hover:border-down"
            onClick={() => setResetOpen(true)}
          >
            Reset account
          </Button>
        </div>
      </header>
      {/* Outside the banner landmark: the modal is its own dialog landmark. */}
      <ResetDialog open={resetOpen} onClose={() => setResetOpen(false)} />
    </>
  );
}
