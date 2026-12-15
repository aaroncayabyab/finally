// frontend/features/header/Header.tsx
// The 64 px header (02-UI-SPEC "Header"): wordmark with the accent brand dot, the three account
// stats and the live connection pill. Plan 02-07 replaces the stat skeletons with live values and
// plan 02-10 adds the Reset button to the right-hand group. Below md it wraps to two rows: brand
// and status on the first, the stats on the second.
"use client";

import { Skeleton } from "@/components/Skeleton";
import { StatusDot } from "@/components/StatusDot";
import { useConnStatus } from "@/lib/market/marketStore";

function Stat({ label, skeletonClassName }: { label: string; skeletonClassName: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs leading-4 whitespace-nowrap text-ink-muted">{label}</span>
      <Skeleton className={skeletonClassName} />
    </div>
  );
}

export function Header() {
  const status = useConnStatus();
  return (
    <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-8 gap-y-3 border-b border-border bg-panel px-4 py-3 md:h-16 md:flex-nowrap md:py-0">
      <h1 className="flex shrink-0 items-baseline gap-0.5 text-xl leading-7 font-semibold text-ink">
        FinAlly
        {/* Accent use 1 of the UI-SPEC reserved list: the brand mark. */}
        <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
      </h1>
      <div className="order-last flex w-full items-center gap-8 md:order-none md:w-auto">
        <Stat label="Portfolio value" skeletonClassName="h-7 w-[120px]" />
        <Stat label="Cash" skeletonClassName="h-5 w-20" />
        <Stat label="Unrealized P&L" skeletonClassName="h-5 w-20" />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-4">
        <StatusDot status={status} />
      </div>
    </header>
  );
}
