// frontend/features/heatmap/Heatmap.tsx
// The portfolio heatmap (PFUI-01, 02-UI-SPEC "Portfolio heatmap"): a 288 px Panel titled
// "Holdings map" holding a Recharts treemap with one tile per priced position. Tile sizes come
// from the frozen heatLayoutStore (they change only on a refetch, a price gained or lost, or every
// TREEMAP_RELAYOUT_MS), tile colors and labels from the live portfolio throttled to HEAT_COLOR_MS,
// so tiles never reorder between ticks (T-02-30). Server tickers render as React text only (T-02-22).
// After a chat action a tile glows through an accent overlay rect, since box-shadow does not paint
// on SVG (03-UI-SPEC "AI did this highlight", CHATUI-05; RESEARCH Pitfall 12).
"use client";

import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement } from "react";
import { Tooltip, Treemap, type TreemapNode } from "recharts";
import { useStore } from "zustand";

import { Panel, PanelState } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { useElementSize } from "@/hooks/useElementSize";
import { useGlow } from "@/hooks/useGlow";
import { useLivePortfolio } from "@/hooks/useLivePortfolio";
import { useThrottledValue } from "@/hooks/useThrottledValue";
import { refreshPortfolio, usePortfolioResource } from "@/lib/account/accountStore";
import { HEAT_COLOR_MS } from "@/lib/chartTiming";
import { cn } from "@/lib/cn";
import {
  formatMoney,
  formatQty,
  formatSignedMoney,
  formatSignedPct,
  signOf,
  withGlyph,
  type Sign,
} from "@/lib/format";
import type { LivePortfolio, LivePosition } from "@/lib/portfolio/derive";
import { heatColor, heatLayoutStore, startHeatLayout } from "@/lib/portfolio/heatmap";
import type { HighlightSource } from "@/lib/ui/highlightStore";
import { selectTicker, useSelected } from "@/lib/ui/selectionStore";

const LOAD_ERROR = "Couldn't load your portfolio. Check that the server is running, then retry.";

/** Label inset from the tile's top-left corner, and the size thresholds below which labels hide. */
const LABEL_INSET = 8;
const LABEL_LINE = 16;
const MIN_LABEL = { width: 32, height: 20 };
const MIN_PCT_LABEL = { width: 56, height: 36 };

const GLOW = "highlight-accent-svg";
const GLOW_SOURCES: readonly HighlightSource[] = ["ai"];

const INK: Record<Sign, string> = {
  up: "text-up",
  down: "text-down",
  flat: "text-ink-muted",
};

const weightFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

type TileDatum = { name: string; size: number };

/** Same tickers in the same order: the throttled view may then stand in for the live one. */
function sameTickers(a: LivePortfolio, b: LivePortfolio): boolean {
  return (
    a.positions.length === b.positions.length &&
    a.positions.every((p, i) => p.ticker === b.positions[i].ticker)
  );
}

export function Heatmap() {
  const portfolio = usePortfolioResource();

  useEffect(() => startHeatLayout(), []);

  let body: ReactElement;
  if (portfolio.data === null) {
    body =
      portfolio.status === "error" ? (
        <PanelState
          heading={LOAD_ERROR}
          action={{ label: "Retry", onClick: () => void refreshPortfolio() }}
        />
      ) : (
        <Skeleton className="size-full" />
      );
  } else if (portfolio.data.positions.length === 0) {
    body = (
      <PanelState
        heading="Nothing to map yet"
        body="Each holding appears here as a tile sized by its weight and colored by its P&L."
      />
    );
  } else {
    body = <HoldingsMap />;
  }

  return (
    <Panel
      title="Holdings map"
      testId="heatmap"
      className="h-[288px]"
      bodyClassName="flex flex-col gap-2"
    >
      {body}
    </Panel>
  );
}

/** The measured plot and its footer; mounted only while the portfolio has positions. */
function HoldingsMap() {
  const layout = useStore(heatLayoutStore);
  const selected = useSelected();
  const live = useLivePortfolio();
  const throttled = useThrottledValue(live, HEAT_COLOR_MS);
  // After a refetch adds or drops a position, show the live view until the throttle catches up,
  // so a new tile is never drawn without its color.
  const view = throttled && live && sameTickers(throttled, live) ? throttled : live;
  const [plotRef, size] = useElementSize<HTMLDivElement>();

  const byTicker = useMemo(
    () => new Map((view?.positions ?? []).map((p) => [p.ticker, p] as const)),
    [view],
  );
  const data = useMemo<TileDatum[]>(
    () => layout.tickers.map((t) => ({ name: t, size: layout.sizes[t] })),
    [layout],
  );
  const awaiting = (live?.positions ?? [])
    .filter((p) => p.marketValue === null)
    .map((p) => p.ticker)
    .join(", ");

  const renderTile = useCallback(
    (node: TreemapNode): ReactElement => (
      <HeatTile node={node} position={byTicker.get(node.name)} selected={node.name === selected} />
    ),
    [byTicker, selected],
  );
  const renderTooltip = useCallback(
    ({ payload }: { payload?: ReadonlyArray<{ payload?: unknown; name?: unknown }> }) => {
      const entry = payload?.[0];
      const node = entry?.payload as { name?: unknown } | undefined;
      const name = typeof node?.name === "string" ? node.name : entry?.name;
      const position = typeof name === "string" ? byTicker.get(name) : undefined;
      return position ? <TileTooltip position={position} /> : null;
    },
    [byTicker],
  );

  const count = layout.tickers.length;
  return (
    <>
      <div
        ref={plotRef}
        role="img"
        aria-label={`Holdings map, ${count} ${count === 1 ? "position" : "positions"}`}
        className="relative min-h-0 flex-1"
      >
        {size.width > 0 && size.height > 0 && count > 0 && (
          <div className="absolute inset-0">
            <TreemapPlot
              data={data}
              width={size.width}
              height={size.height}
              renderTile={renderTile}
              renderTooltip={renderTooltip}
            />
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 text-xs leading-4 text-ink-muted">
        <p className="min-w-0 truncate">
          {awaiting !== "" && `Not shown, awaiting price: ${awaiting}`}
        </p>
        <HeatLegend />
      </div>
    </>
  );
}

type TreemapPlotProps = {
  data: TileDatum[];
  width: number;
  height: number;
  renderTile: (node: TreemapNode) => ReactElement;
  renderTooltip: (props: {
    payload?: ReadonlyArray<{ payload?: unknown; name?: unknown }>;
  }) => ReactElement | null;
};

/** Memoized so the 2 Hz live portfolio re-renders the treemap only when its inputs change. */
const TreemapPlot = memo(function TreemapPlot({
  data,
  width,
  height,
  renderTile,
  renderTooltip,
}: TreemapPlotProps) {
  return (
    <Treemap
      width={width}
      height={height}
      data={data}
      dataKey="size"
      nameKey="name"
      isAnimationActive={false}
      isUpdateAnimationActive={false}
      nodeGap={2}
      content={renderTile}
    >
      <Tooltip isAnimationActive={false} cursor={false} content={renderTooltip} />
    </Treemap>
  );
});

type HeatTileProps = {
  node: TreemapNode;
  position: LivePosition | undefined;
  selected: boolean;
};

/** One tile: SVG only, since the treemap renders it inside its own <svg>. */
function HeatTile({ node, position, selected }: HeatTileProps): ReactElement {
  const { x, y, name, depth } = node;
  // Hooks before the root-node early return (rules of hooks).
  const glowRef = useRef<SVGRectElement>(null);
  const glow = useGlow({ ref: glowRef, ticker: name, className: GLOW, sources: GLOW_SOURCES });
  if (depth === 0) return <g />;
  // A very small position can be squeezed below zero by the tile gap; it keeps its (empty) tile.
  const width = Math.max(0, node.width);
  const height = Math.max(0, node.height);
  const pct = position?.pnlPct ?? null;
  const sign = signOf(pct);
  const showLabels = width >= MIN_LABEL.width && height >= MIN_LABEL.height;
  const showPct = showLabels && width >= MIN_PCT_LABEL.width && height >= MIN_PCT_LABEL.height;
  return (
    <g
      data-testid={`heatmap-tile-${name}`}
      data-pnl-sign={sign}
      data-selected={selected ? "true" : "false"}
      data-highlight={glow?.source}
      className="group"
      style={{ cursor: "pointer" }}
      onClick={() => selectTicker(name)}
    >
      <rect x={x} y={y} width={width} height={height} rx={4} style={{ fill: heatColor(pct) }} />
      {width > 1 && height > 1 && (
        <rect
          x={x + 0.5}
          y={y + 0.5}
          width={width - 1}
          height={height - 1}
          rx={3.5}
          fill="none"
          stroke="rgb(255 255 255 / 0.4)"
          strokeWidth={1}
          pointerEvents="none"
          className="opacity-0 group-hover:opacity-100"
        />
      )}
      {selected && width > 2 && height > 2 && (
        <rect
          x={x + 1}
          y={y + 1}
          width={width - 2}
          height={height - 2}
          rx={3}
          fill="none"
          style={{ stroke: "var(--color-accent)" }}
          strokeWidth={2}
          pointerEvents="none"
        />
      )}
      {/* The transient glow sits on top of the fill and the selected outline, under the labels.
          Its base opacities are 0, so it is invisible once its animation ends. */}
      {glow !== undefined && width > 2 && height > 2 && (
        <rect
          ref={glowRef}
          x={x + 1}
          y={y + 1}
          width={width - 2}
          height={height - 2}
          rx={3}
          style={{ stroke: "var(--color-accent)", fill: "var(--color-accent)" }}
          strokeWidth={2}
          pointerEvents="none"
          className={GLOW}
        />
      )}
      {showLabels && (
        <text
          x={x + LABEL_INSET}
          y={y + LABEL_INSET}
          dominantBaseline="hanging"
          fill="#ffffff"
          fontSize={12}
          fontWeight={600}
          pointerEvents="none"
          className="font-mono"
        >
          {name}
        </text>
      )}
      {showPct && (
        <text
          x={x + LABEL_INSET}
          y={y + LABEL_INSET + LABEL_LINE}
          dominantBaseline="hanging"
          fill="#ffffff"
          fontSize={12}
          fontWeight={400}
          pointerEvents="none"
          className="tabular-nums"
        >
          {withGlyph(formatSignedPct(pct), sign)}
        </text>
      )}
    </g>
  );
}

function TileTooltip({ position }: { position: LivePosition }) {
  const pnlSign = signOf(position.pnl);
  const pctSign = signOf(position.pnlPct);
  return (
    <div className="rounded-md border border-border bg-overlay px-3 py-2 text-xs leading-4 shadow-lg">
      <p className="font-mono text-sm leading-5 font-semibold text-ink">{position.ticker}</p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
        <dt className="text-ink-muted">Qty</dt>
        <dd className="text-right text-ink">{formatQty(position.quantity)}</dd>
        <dt className="text-ink-muted">Value</dt>
        <dd className="text-right text-ink">{formatMoney(position.marketValue)}</dd>
        <dt className="text-ink-muted">Weight</dt>
        <dd className="text-right text-ink">
          {position.weight === null ? "—" : weightFormat.format(position.weight)}
        </dd>
        <dt className="text-ink-muted">Unrealized P&amp;L</dt>
        <dd className={cn("text-right", INK[pnlSign])}>
          {withGlyph(formatSignedMoney(position.pnl), pnlSign)}{" "}
          <span className={INK[pctSign]}>{formatSignedPct(position.pnlPct)}</span>
        </dd>
      </dl>
    </div>
  );
}

function HeatLegend() {
  return (
    <div className="flex shrink-0 items-center gap-2 tabular-nums">
      <span>−5%</span>
      <span
        aria-hidden="true"
        className="h-2 w-24 rounded-sm"
        style={{
          backgroundImage:
            "linear-gradient(to right in oklab, var(--color-heat-down), var(--color-heat-0), var(--color-heat-up))",
        }}
      />
      <span>+5%</span>
    </div>
  );
}
