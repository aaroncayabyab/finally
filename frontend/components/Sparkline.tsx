// frontend/components/Sparkline.tsx
// A 72x24 SVG sparkline of one ticker's prices since page load (MKT-01, 02-UI-SPEC "Charts").
// It reads the shared series from marketStore, whose array identity changes only when this
// ticker gets a new point, so the path is recomputed only then.
"use client";

import { memo, useMemo } from "react";

import { cn } from "@/lib/cn";
import type { Sign } from "@/lib/format";
import { useSeries } from "@/lib/market/marketStore";
import { sparkPath, sparkSign } from "@/lib/market/sparkPath";

const WIDTH = 72;
const HEIGHT = 24;

const INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-muted",
};

export const Sparkline = memo(function Sparkline({ ticker }: { ticker: string }) {
  const series = useSeries(ticker);
  const d = useMemo(() => sparkPath(series, WIDTH, HEIGHT), [series]);
  const sign = useMemo(() => sparkSign(series), [series]);

  return (
    <svg
      data-testid={`sparkline-${ticker}`}
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      focusable="false"
      className="block shrink-0 overflow-visible"
    >
      {d === null ? (
        <line
          x1={0}
          y1={HEIGHT / 2}
          x2={WIDTH}
          y2={HEIGHT / 2}
          stroke="currentColor"
          strokeWidth={1}
          strokeDasharray="2 2"
          vectorEffect="non-scaling-stroke"
          className="text-border"
        />
      ) : (
        <path
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className={cn(INK[sign])}
        />
      )}
    </svg>
  );
});
