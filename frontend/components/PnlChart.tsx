"use client";

import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Panel from "./Panel";
import { fmtDateTime, fmtSigned, fmtTime, fmtUsd } from "@/lib/format";
import type { Snapshot } from "@/lib/types";

interface PnlChartProps {
  snapshots: Snapshot[];
  liveTotal: number | null;
  /** Time of the live point (epoch ms), normally the last price tick. */
  liveTime: number;
}

export interface PnlPoint {
  t: number;
  v: number;
}

/** History from the backend plus the current live total as the last point. */
export function buildPnlSeries(snapshots: Snapshot[], liveTotal: number | null, now: number): PnlPoint[] {
  const pts = snapshots
    .map((s) => ({ t: Date.parse(s.recorded_at), v: s.total_value }))
    .filter((p) => !Number.isNaN(p.t))
    .sort((a, b) => a.t - b.t);
  if (liveTotal != null) {
    const lastT = pts.length ? pts[pts.length - 1].t : -Infinity;
    pts.push({ t: Math.max(now, lastT + 1), v: liveTotal });
  }
  return pts;
}

export default function PnlChart({ snapshots, liveTotal, liveTime }: PnlChartProps) {
  const series = buildPnlSeries(snapshots, liveTotal, liveTime);
  const first = series[0]?.v ?? null;
  const last = series[series.length - 1]?.v ?? null;
  const change = first != null && last != null ? last - first : null;
  const color = change != null && change < 0 ? "var(--color-down)" : "var(--color-up)";
  const spanMs = series.length > 1 ? series[series.length - 1].t - series[0].t : 0;
  const tickFmt = spanMs > 20 * 3600_000 ? fmtDateTime : fmtTime;
  const values = series.map((p) => p.v);
  const range = values.length ? Math.max(...values) - Math.min(...values) : 0;
  // Show cents when the range is narrow, so ticks don't repeat the same dollar figure.
  const yFmt = (v: number) =>
    range < 20 ? fmtUsd(v) : `$${Math.round(v).toLocaleString("en-US")}`;

  return (
    <Panel
      title="Portfolio value"
      meta={change != null ? `${fmtSigned(change)} over this history` : undefined}
      testId="pnl-chart"
      bodyClassName="p-1"
    >
      <div className="h-full" data-testid="pnl-chart-body" data-points={series.length}>
        {series.length < 2 ? (
          <div className="flex h-full items-center justify-center text-[12px] text-dim">Collecting portfolio history…</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="pnlFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.2} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={tickFmt}
                stroke="var(--color-rule-strong)"
                tick={{ fill: "var(--color-dim)", fontSize: 10 }}
                minTickGap={40}
              />
              <YAxis
                dataKey="v"
                orientation="right"
                domain={["auto", "auto"]}
                tickFormatter={yFmt}
                stroke="var(--color-rule-strong)"
                tick={{ fill: "var(--color-dim)", fontSize: 10 }}
                width={range < 20 ? 72 : 60}
              />
              {first != null ? <ReferenceLine y={first} stroke="var(--color-rule-strong)" strokeDasharray="3 3" /> : null}
              <Tooltip
                isAnimationActive={false}
                contentStyle={{ background: "#19212c", border: "1px solid #2f3a48", fontSize: 12 }}
                labelStyle={{ color: "#6f7c8e" }}
                labelFormatter={(v) => fmtDateTime(Number(v))}
                formatter={(v) => [fmtUsd(Number(v)), "Total value"]}
              />
              <Area
                type="linear"
                dataKey="v"
                stroke={color}
                strokeWidth={1.5}
                fill="url(#pnlFill)"
                isAnimationActive={false}
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Panel>
  );
}
