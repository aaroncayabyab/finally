// frontend/lib/market/sparkPath.ts
// RED skeleton: contract only (implemented in the GREEN step).
import type { Sign } from "@/lib/format";

import type { Point } from "./series";

export function sparkPath(
  _points: readonly Point[] | undefined,
  _width: number,
  _height: number,
): string | null {
  return null;
}

export function sparkSign(_points: readonly Point[] | undefined): Sign {
  return "flat";
}
