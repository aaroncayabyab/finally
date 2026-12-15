// frontend/features/positions/PositionsTable.tsx
// The positions frame (02-UI-SPEC "Positions table"): a flush Panel, min height 216 px, showing
// 3 skeleton rows of 36 px until GET /api/portfolio first answers. Plan 02-07 adds the table, the
// count, the empty and error states and row selection.
"use client";

import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { usePortfolioResource } from "@/lib/account/accountStore";

const SKELETON_ROWS = 3;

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

export function PositionsTable() {
  const portfolio = usePortfolioResource();
  const loading = portfolio.status === "idle" || portfolio.status === "loading";
  return (
    <Panel title="Positions" testId="positions-table" flush className="min-h-[216px]">
      {loading && (
        <div data-state="loading">
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <SkeletonRow key={i} />
          ))}
        </div>
      )}
    </Panel>
  );
}
