// frontend/features/chart/MainChart.tsx
// The main chart (MKT-04, 02-UI-SPEC "Main chart panel" and "Charts"): the selected ticker's
// prices since page load on a true time axis, under a header with the ticker, live price and
// change. The plot reports its state through data-state (warming | ready) and data-reason
// (loading | nothing-selected | awaiting-price | collecting | ready). The shared axis, grid,
// tooltip and domain rules are exported for the P&L chart (plan 02-08), so both charts match.
"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";

import { ChangeChip } from "@/components/ChangeChip";
import { FlashPrice } from "@/components/FlashPrice";
import { PanelState } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useThrottledValue } from "@/hooks/useThrottledValue";
import { useWatchlistResource } from "@/lib/account/accountStore";
import { MAIN_CHART_THROTTLE_MS } from "@/lib/chartTiming";
import { cn } from "@/lib/cn";
import { formatPrice, formatTime } from "@/lib/format";
import { usePrice, useSeries } from "@/lib/market/marketStore";
import { useSelected } from "@/lib/ui/selectionStore";

// --- shared chart anatomy (02-UI-SPEC "Charts") ---

/** Theme tokens from app/globals.css, used as SVG paint so the charts follow the theme. */
export const CHART_INK = {
  primary: "var(--color-primary)",
  up: "var(--color-up)",
  down: "var(--color-down)",
  panel: "var(--color-panel)",
  grid: "var(--color-raised)",
  axis: "var(--color-border-strong)",
  tick: "var(--color-ink-muted)",
} as const;

/** Label 12 muted axis ticks (tabular figures come from the chart's tabular-nums class). */
export const AXIS_TICK = { fontSize: 12, fill: CHART_INK.tick } as const;

/** The X axis keeps only a 1 px baseline. */
export const AXIS_LINE = { stroke: CHART_INK.axis, strokeWidth: 1 } as const;

/** Hover crosshair: a vertical 1 px dashed line. */
export const CROSSHAIR = {
  stroke: CHART_INK.axis,
  strokeWidth: 1,
  strokeDasharray: "3 3",
} as const;

/** Room around the plot so the active dot and its ring are never clipped. */
export const PLOT_MARGIN = { top: 8, right: 0, bottom: 0, left: 0 } as const;

/**
 * A Y domain fitted to the data with 8% of the range as padding on each side, at least `minPad`
 * (so a flat series still gets a band), never zero-based. Null values are skipped.
 */
export function paddedDomain(
  points: readonly { v: number | null }[] | undefined,
  minPad: number,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of points ?? []) {
    if (p.v === null || !Number.isFinite(p.v)) continue;
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
  }
  if (min > max) return [0, 1];
  const pad = Math.max((max - min) * 0.08, minPad);
  return [min - pad, max + pad];
}

/** A safe SVG id from React's useId, whose characters are not valid in url(#…) everywhere. */
export function svgId(raw: string, prefix: string): string {
  return `${prefix}-${raw.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/** The tooltip card shared by both charts: the value, then its time. */
export function ChartTooltipCard({ value, time }: { value: string; time: number }) {
  return (
    <div className="rounded-md border border-border bg-overlay px-3 py-2">
      <div className="text-sm leading-5 font-semibold text-ink tabular-nums">{value}</div>
      <div className="text-xs leading-4 text-ink-muted tabular-nums">{formatTime(time)}</div>
    </div>
  );
}

type TimePoint = { t: number; v: number | null };

/** The hovered data point, or null when there is none or it is a gap. */
export function hoveredPoint(props: TooltipContentProps): { t: number; v: number } | null {
  if (!props.active) return null;
  const point = props.payload?.[0]?.payload as TimePoint | undefined;
  if (!point || point.v === null || !Number.isFinite(point.v)) return null;
  return { t: point.t, v: point.v };
}

function PriceTooltip(props: TooltipContentProps) {
  const point = hoveredPoint(props);
  if (point === null) return null;
  return <ChartTooltipCard value={formatPrice(point.v)} time={point.t} />;
}

// --- main chart ---

/** The plot-shaped skeleton shows this long before the warming-up message (UI-SPEC Loading). */
const SKELETON_MS = 300;

type Reason = "loading" | "nothing-selected" | "awaiting-price" | "collecting" | "ready";

/** A warming-up message over a 1 px dashed midline (02-UI-SPEC "Main chart panel"). */
function WarmingState({ heading, body }: { heading: string; body: string }) {
  return (
    <div className="relative h-full">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-1/2 border-t border-dashed border-border"
      />
      <PanelState
        heading={heading}
        body={body}
        className="relative [&>*]:bg-panel [&>*]:px-2"
      />
    </div>
  );
}

export function MainChart() {
  const selected = useSelected();
  const ticker = selected ?? "";
  const watchlist = useWatchlistResource();
  const entry = useMemo(
    () => watchlist.data?.find((e) => e.ticker === selected),
    [watchlist.data, selected],
  );
  const live = usePrice(ticker);
  const price = live?.price ?? entry?.price ?? null;
  const reference = live?.reference_price ?? entry?.reference_price ?? null;

  // The series is shared with the sparklines; the chart redraws at most once per throttle
  // interval (RESEARCH Pitfall 12). A throttled value still holding the previous ticker's
  // series is never drawn: after a selection change the new series shows at once.
  const liveSeries = useSeries(ticker);
  const keyed = useMemo(() => ({ ticker, series: liveSeries }), [ticker, liveSeries]);
  const throttled = useThrottledValue(keyed, MAIN_CHART_THROTTLE_MS);
  const series = throttled.ticker === ticker ? throttled.series : liveSeries;

  const [skeletonDone, setSkeletonDone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSkeletonDone(true), SKELETON_MS);
    return () => clearTimeout(timer);
  }, []);

  const yDomain = useMemo(() => paddedDomain(series, 0.05), [series]);
  const gradientId = svgId(useId(), "main-chart-fill");

  let reason: Reason;
  if (selected === null) reason = watchlist.data === null ? "loading" : "nothing-selected";
  else if (price === null) reason = "awaiting-price";
  else if (series === undefined || series.length < 2) reason = "collecting";
  else reason = "ready";
  const ready = reason === "ready";

  let plot;
  if (reason === "loading" || (reason === "collecting" && !skeletonDone)) {
    plot = <Skeleton className="size-full" />;
  } else if (reason === "nothing-selected") {
    plot = (
      <WarmingState
        heading="Nothing selected"
        body="Add a ticker to the watchlist to see its chart."
      />
    );
  } else if (reason === "awaiting-price") {
    plot = (
      <WarmingState
        heading={`Awaiting first price for ${ticker}`}
        body="The chart starts when the first price arrives."
      />
    );
  } else if (reason === "collecting") {
    plot = (
      <WarmingState
        heading="Collecting live prices…"
        body="The chart fills in as prices stream in."
      />
    );
  } else {
    const last = series?.[series.length - 1]?.v;
    plot = (
      <div
        role="img"
        aria-label={`${ticker} price since page load, last ${formatPrice(last)}`}
        className="size-full"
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
              <stop offset="0%" stopColor={CHART_INK.primary} stopOpacity={0.28} />
              <stop offset="100%" stopColor={CHART_INK.primary} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART_INK.grid} strokeWidth={1} />
          <XAxis
            type="number"
            dataKey="t"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => formatTime(t)}
            tickCount={5}
            tick={AXIS_TICK}
            axisLine={AXIS_LINE}
            tickLine={false}
          />
          <YAxis
            orientation="right"
            domain={yDomain}
            tickCount={4}
            tickFormatter={(v: number) => formatPrice(v)}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            width="auto"
          />
          <Tooltip content={PriceTooltip} cursor={CROSSHAIR} isAnimationActive={false} />
          <Area
            type="linear"
            dataKey="v"
            stroke={CHART_INK.primary}
            strokeWidth={2}
            strokeLinejoin="round"
            fill={`url(#${gradientId})`}
            dot={false}
            activeDot={{ r: 4, fill: CHART_INK.primary, stroke: CHART_INK.panel, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </div>
    );
  }

  return (
    <section
      data-testid="main-chart"
      data-ticker={ticker}
      data-state={ready ? "ready" : "warming"}
      data-reason={reason}
      aria-label={selected ? `${selected} price chart` : "Price chart"}
      className="flex h-[344px] flex-col overflow-hidden rounded-lg border border-border bg-panel"
    >
      <div className="flex shrink-0 items-center gap-3 p-4">
        {selected !== null && (
          <>
            <span
              data-testid="main-chart-ticker"
              className="font-mono text-xl leading-7 font-semibold text-ink"
            >
              {selected}
            </span>
            {/* Keyed by ticker: a switch remounts the cell with no previous price, so it is
                never shown as a tick (review WR-02, MKT-02). */}
            <FlashPrice
              key={selected}
              price={price}
              testId="main-chart-price"
              className="text-xl leading-7 font-semibold text-ink"
            />
            <ChangeChip
              price={price}
              reference={reference}
              showDollar
              testId="main-chart-change"
            />
          </>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs leading-4 text-ink-muted">
          <span
            aria-hidden="true"
            className={cn("size-1.5 rounded-full bg-up", !ready && "animate-pulse-soft")}
          />
          Live · since page load
        </span>
      </div>
      <div className="min-h-0 flex-1 px-4 pb-4">{plot}</div>
    </section>
  );
}
