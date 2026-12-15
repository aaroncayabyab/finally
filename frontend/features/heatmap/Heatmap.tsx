// frontend/features/heatmap/Heatmap.tsx
// The portfolio heatmap frame (02-UI-SPEC "Portfolio heatmap"): a 288 px Panel titled
// "Holdings map" with one full-plot skeleton until GET /api/portfolio first answers. Plan 02-09
// adds the treemap, its legend and the empty, error and awaiting-price states.
"use client";

import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { usePortfolioResource } from "@/lib/account/accountStore";

export function Heatmap() {
  const portfolio = usePortfolioResource();
  return (
    <Panel title="Holdings map" testId="heatmap" className="h-[288px]">
      {portfolio.data === null && <Skeleton className="size-full" />}
    </Panel>
  );
}
