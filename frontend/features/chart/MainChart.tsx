// frontend/features/chart/MainChart.tsx
// The main chart frame (02-UI-SPEC "Main chart panel"): a 344 px panel with its own 16 px header
// row (not the generic Panel header) and a plot-shaped skeleton below it. `data-ticker` follows
// the selected ticker. Plan 02-08 adds the ticker, live price and change, the Recharts plot, the
// warming-up states and `data-state`.
"use client";

import { Skeleton } from "@/components/Skeleton";
import { useSelected } from "@/lib/ui/selectionStore";

export function MainChart() {
  const selected = useSelected();
  return (
    <section
      data-testid="main-chart"
      data-ticker={selected ?? ""}
      aria-label={selected ? `${selected} price chart` : "Price chart"}
      className="flex h-[344px] flex-col overflow-hidden rounded-lg border border-border bg-panel"
    >
      <div className="flex shrink-0 items-center gap-3 p-4">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">
        <Skeleton className="size-full" />
      </div>
    </section>
  );
}
