// frontend/features/pnl/PnlChart.tsx
// The P&L chart (PFUI-02, 02-UI-SPEC "P&L chart" and "Charts"): stored portfolio history on a
// true time axis with the live total as one trailing point, replaced about once a second, so the
// right edge matches the header. History refetches every 60 s here (trades and resets refetch it
// through lib/account/actions.ts). The section is hand-built rather than a Panel because it
// carries data-points (non-null plotted points), data-breaks (null points, each a line break
// across an outage), data-isolated (stored snapshots no segment reaches, drawn as dots) and
// data-trend (up | down) for tests.
"use client";

import { useEffect, useId, useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";
import { useStore } from "zustand";

import { PanelState } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import {
  AXIS_LINE,
  AXIS_TICK,
  CHART_INK,
  ChartTooltipCard,
  CROSSHAIR,
  hoveredPoint,
  paddedDomain,
  PLOT_MARGIN,
  svgId,
} from "@/features/chart/MainChart";
import { useLivePortfolio } from "@/hooks/useLivePortfolio";
import { useThrottledValue } from "@/hooks/useThrottledValue";
import { refreshHistory, useHistoryResource } from "@/lib/account/accountStore";
import { HISTORY_REFRESH_MS, PNL_TAIL_MS } from "@/lib/chartTiming";
import { cn } from "@/lib/cn";
import {
  DASH,
  formatAxisTime,
  formatMoney,
  formatSignedMoney,
  formatSignedPct,
  type Sign,
  signOf,
  withGlyph,
} from "@/lib/format";
import { marketStore } from "@/lib/market/marketStore";
import { round2 } from "@/lib/portfolio/derive";
import { buildPnlSeries, isolatedPoints } from "@/lib/portfolio/pnlSeries";

const HISTORY_ERROR = "Couldn't load portfolio history. Retry, or wait for the next update.";

const SIGN_INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-muted",
};

function MoneyTooltip(props: TooltipContentProps) {
  const point = hoveredPoint(props);
  if (point === null) return null;
  return <ChartTooltipCard value={formatMoney(point.v)} time={point.t} />;
}

/** The trailing live point: an 8 px dot with a 2 px panel ring and a soft pulsing halo. */
function LiveDot({ cx, cy, color }: { cx?: number; cy?: number; color: string }) {
  if (cx === undefined || cy === undefined) return <g />;
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={8}
        fill={color}
        opacity={0.25}
        className="motion-safe:animate-pulse"
      />
      <circle cx={cx} cy={cy} r={4} fill={color} stroke={CHART_INK.panel} strokeWidth={2} />
    </g>
  );
}

export function PnlChart() {
  const history = useHistoryResource();
  const portfolio = useLivePortfolio();
  const firstTickAt = useStore(marketStore, (s) => s.firstTickAt);
  const lastTickAt = useStore(marketStore, (s) => s.lastTickAt);

  // The live tail moves at most once per PNL_TAIL_MS (RESEARCH Pitfall 12).
  const liveTotal = portfolio?.totalValue ?? null;
  const tail = useMemo(() => ({ total: liveTotal, at: lastTickAt }), [liveTotal, lastTickAt]);
  const shownTail = useThrottledValue(tail, PNL_TAIL_MS);

  useEffect(() => {
    const timer = setInterval(() => void refreshHistory(), HISTORY_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const snapshots = history.data;
  const series = useMemo(
    () => buildPnlSeries(snapshots ?? [], shownTail.total, shownTail.at, firstTickAt),
    [snapshots, shownTail, firstTickAt],
  );
  // The tail is the last point whenever the live total is known (buildPnlSeries).
  const hasTail = shownTail.total !== null && shownTail.at !== null;
  const isolated = useMemo(() => isolatedPoints(series, hasTail), [series, hasTail]);
  const yDomain = useMemo(() => paddedDomain(series, 1), [series]);
  const gradientId = svgId(useId(), "pnl-chart-fill");
  const titleId = useId();

  const plotted = series.filter((p) => p.v !== null);
  const first = plotted.length > 0 ? plotted[0] : null;
  const last = plotted.length > 0 ? plotted[plotted.length - 1] : null;
  const total = shownTail.total;
  const tailPoint = hasTail ? last : null;

  // Change since the first plotted point; the chart is down-colored only below it.
  let change: { money: string; pct: string; sign: Sign } | null = null;
  if (total !== null && first !== null && first.v !== null) {
    const diff = round2(total - first.v);
    const sign = signOf(diff);
    const pct = first.v === 0 ? null : round2((diff / first.v) * 100);
    change = {
      money: withGlyph(formatSignedMoney(diff), sign),
      pct: withGlyph(formatSignedPct(pct), sign),
      sign,
    };
  }
  const reference = total ?? last?.v ?? null;
  const below = first !== null && first.v !== null && reference !== null && reference < first.v;
  const trend = below ? "down" : "up";
  const color = trend === "up" ? CHART_INK.up : CHART_INK.down;
  const span = first !== null && last !== null ? last.t - first.t : 0;

  let body;
  if (snapshots === null && history.status === "error") {
    body = (
      <PanelState
        heading={HISTORY_ERROR}
        action={{ label: "Retry", onClick: () => void refreshHistory() }}
      />
    );
  } else if (snapshots === null) {
    body = <Skeleton className="size-full" />;
  } else {
    body = (
      <div className="flex h-full flex-col gap-2">
        <div
          role="img"
          aria-label={`Portfolio value over time, now ${formatMoney(total ?? last?.v)}`}
          className="min-h-0 flex-1"
        >
          <AreaChart
            responsive
            data={series}
            margin={PLOT_MARGIN}
            className="tabular-nums"
            style={{ width: "100%", height: "100%" }}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.24} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} strokeWidth={1} />
            <XAxis
              type="number"
              dataKey="t"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t: number) => formatAxisTime(t, span)}
              tickCount={5}
              tick={AXIS_TICK}
              axisLine={AXIS_LINE}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              domain={yDomain}
              tickCount={4}
              tickFormatter={(v: number) => formatMoney(v)}
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              width="auto"
            />
            <Tooltip content={MoneyTooltip} cursor={CROSSHAIR} isAnimationActive={false} />
            <Area
              type="linear"
              dataKey="v"
              connectNulls={false}
              stroke={color}
              strokeWidth={2}
              strokeLinejoin="round"
              fill={`url(#${gradientId})`}
              dot={false}
              activeDot={{ r: 4, fill: color, stroke: CHART_INK.panel, strokeWidth: 2 }}
              isAnimationActive={false}
            />
            {isolated.map((p) => (
              <ReferenceDot key={p.t} x={p.t} y={p.v} r={3} fill={color} stroke="none" />
            ))}
            {tailPoint !== null && tailPoint.v !== null && (
              <ReferenceDot
                x={tailPoint.t}
                y={tailPoint.v}
                shape={(dot) => <LiveDot cx={dot.cx} cy={dot.cy} color={color} />}
              />
            )}
          </AreaChart>
        </div>
        {snapshots.length <= 1 && (
          <p className="shrink-0 text-xs leading-4 text-ink-muted">History builds every minute.</p>
        )}
      </div>
    );
  }

  return (
    <section
      aria-labelledby={titleId}
      data-testid="pnl-chart"
      data-points={plotted.length}
      data-breaks={series.length - plotted.length}
      data-isolated={isolated.length}
      data-trend={trend}
      className="flex h-[288px] min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-panel"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <h2
          id={titleId}
          className="truncate text-xs leading-4 font-semibold tracking-[0.06em] text-ink-muted uppercase"
        >
          Portfolio value
        </h2>
        <span
          data-testid="pnl-change"
          data-sign={change?.sign ?? "flat"}
          className={cn(
            "flex shrink-0 gap-2 text-xs leading-4 whitespace-nowrap tabular-nums",
            SIGN_INK[change?.sign ?? "flat"],
          )}
        >
          {change === null ? (
            DASH
          ) : (
            <>
              <span>{change.money}</span>
              <span>{change.pct}</span>
            </>
          )}
        </span>
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">{body}</div>
    </section>
  );
}
