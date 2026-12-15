// frontend/features/pnl/PnlChart.tsx
// The P&L chart frame (02-UI-SPEC "P&L chart"): a 288 px Panel titled "Portfolio value" with a
// plot-shaped skeleton until GET /api/portfolio/history first answers. Plan 02-08 adds the
// change line, the Recharts time-scale plot with its live tail, and the empty and error states.
"use client";

import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useHistoryResource } from "@/lib/account/accountStore";

export function PnlChart() {
  const history = useHistoryResource();
  return (
    <Panel title="Portfolio value" testId="pnl-chart" className="h-[288px]">
      {history.data === null && <Skeleton className="size-full" />}
    </Panel>
  );
}
