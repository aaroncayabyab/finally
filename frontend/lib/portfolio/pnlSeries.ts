// frontend/lib/portfolio/pnlSeries.ts
// Contract stub for the RED step of plan 02-08 Task 2; the GREEN commit implements it.
import type { Snapshot } from "@/lib/api/types";

export const GAP_MS = 0;

export type PnlPoint = { t: number; v: number | null };

export function buildPnlSeries(
  snapshots: readonly Snapshot[],
  liveTotal: number | null,
  liveAt: number | null,
  firstTickAt: number | null,
): PnlPoint[] {
  void snapshots;
  void liveTotal;
  void liveAt;
  void firstTickAt;
  return [];
}
