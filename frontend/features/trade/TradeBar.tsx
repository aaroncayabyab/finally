// frontend/features/trade/TradeBar.tsx
// The 64 px trade bar frame (02-UI-SPEC "Trade bar"): styled like a Panel, with the title only.
// It never shows skeletons (UI-SPEC "Loading States"). Plan 02-07 adds the ticker and quantity
// fields, the Buy and Sell buttons and the message area to this row.
"use client";

import { useId } from "react";

export function TradeBar() {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="flex h-16 items-center gap-2 rounded-lg border border-border bg-panel px-4 py-3"
    >
      <h2
        id={titleId}
        className="shrink-0 text-xs leading-4 font-semibold tracking-[0.06em] text-ink-muted uppercase"
      >
        Trade
      </h2>
    </section>
  );
}
