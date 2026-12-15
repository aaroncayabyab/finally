import type { PricePoint } from "@/lib/priceStore";

interface SparklineProps {
  points: PricePoint[];
  width?: number;
  height?: number;
  /** Color the line against this price (the session reference); defaults to the first point. */
  baseline?: number | null;
}

/** Plain SVG path of recent prices. */
export default function Sparkline({ points, width = 84, height = 24, baseline }: SparklineProps) {
  if (points.length < 2) {
    return (
      <svg width={width} height={height} aria-hidden="true" data-testid="sparkline">
        <line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke="var(--color-rule-strong)" strokeDasharray="2 3" />
      </svg>
    );
  }
  let min = Infinity;
  let max = -Infinity;
  for (const pt of points) {
    if (pt.p < min) min = pt.p;
    if (pt.p > max) max = pt.p;
  }
  const span = max - min || 1;
  const pad = 2;
  const stepX = width / (points.length - 1);
  const y = (p: number) => pad + (height - 2 * pad) * (1 - (p - min) / span);
  const d = points.map((pt, i) => `${i === 0 ? "M" : "L"}${(i * stepX).toFixed(1)},${y(pt.p).toFixed(1)}`).join("");
  const last = points[points.length - 1].p;
  const base = baseline ?? points[0].p;
  const color = last >= base ? "var(--color-up)" : "var(--color-down)";
  return (
    <svg width={width} height={height} aria-hidden="true" data-testid="sparkline" data-points={points.length}>
      <path d={d} fill="none" stroke={color} strokeWidth={1.25} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
