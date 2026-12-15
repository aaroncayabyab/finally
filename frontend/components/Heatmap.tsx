"use client";

import { ResponsiveContainer, Treemap } from "recharts";
import type { TreemapNode } from "recharts/types/chart/Treemap";
import Panel from "./Panel";
import { fmtPct } from "@/lib/format";
import type { LivePosition } from "@/lib/portfolio";

interface HeatmapProps {
  positions: LivePosition[];
  onSelect: (ticker: string) => void;
}

const NEUTRAL: [number, number, number] = [36, 45, 57];
const UP: [number, number, number] = [38, 194, 129];
const DOWN: [number, number, number] = [239, 83, 80];
/** P&L % at which a tile reaches full color. */
const FULL_SCALE_PCT = 5;

/** Diverging color: neutral slate at 0%, saturating to green/red by ±5%. */
export function pnlColor(pct: number | null): string {
  if (pct == null || Math.abs(pct) < 0.005) return `rgb(${NEUTRAL.join(",")})`;
  const target = pct > 0 ? UP : DOWN;
  const k = 0.35 + 0.65 * Math.min(Math.abs(pct) / FULL_SCALE_PCT, 1);
  const c = NEUTRAL.map((n, i) => Math.round(n + (target[i] - n) * k));
  return `rgb(${c.join(",")})`;
}

interface TileData {
  name: string;
  size: number;
  pnlPercent: number | null;
  [key: string]: unknown;
}

function Tile(node: TreemapNode) {
  const { x, y, width, height, depth, name } = node;
  if (depth !== 1) return <g />;
  const pct = node.pnlPercent as number | null;
  const tone = pct == null || Math.abs(pct) < 0.005 ? "flat" : pct > 0 ? "up" : "down";
  const showText = width > 44 && height > 30;
  const big = width > 110 && height > 60;
  return (
    <g data-testid={`heatmap-tile-${name}`} data-pnl={tone}>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={pnlColor(pct)}
        stroke="var(--color-panel)"
        strokeWidth={2}
        style={{ cursor: "pointer" }}
      />
      {showText ? (
        <>
          <text
            x={x + 7}
            y={y + (big ? 20 : 16)}
            fill="#ffffff"
            fontSize={big ? 15 : 12}
            fontWeight={700}
            style={{ fontStretch: "110%" }}
          >
            {name}
          </text>
          <text x={x + 7} y={y + (big ? 38 : 29)} fill="rgba(255,255,255,0.85)" fontSize={big ? 12 : 10}>
            {fmtPct(pct)}
          </text>
        </>
      ) : null}
    </g>
  );
}

export default function Heatmap({ positions, onSelect }: HeatmapProps) {
  const data: TileData[] = positions
    .map((p) => ({
      name: p.ticker,
      size: Math.abs(p.marketValue ?? p.quantity * p.avgCost),
      pnlPercent: p.pnlPercent,
    }))
    .filter((d) => d.size > 0);

  return (
    <Panel title="Portfolio heatmap" meta="Size by weight, color by P&L" testId="heatmap" bodyClassName="p-1">
      {data.length === 0 ? (
        <div className="flex h-full items-center justify-center px-6 text-center text-[12px] text-dim" data-testid="heatmap-empty">
          Positions will appear here, sized by weight and colored by profit or loss.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <Treemap
            data={data}
            dataKey="size"
            nameKey="name"
            aspectRatio={4 / 3}
            isAnimationActive={false}
            content={Tile}
            onClick={(node) => onSelect(String(node.name))}
          />
        </ResponsiveContainer>
      )}
    </Panel>
  );
}
