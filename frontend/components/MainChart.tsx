"use client";

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Panel from "./Panel";
import { changePercent } from "@/lib/portfolio";
import { fmtPct, fmtPrice, fmtSigned, fmtTime, tone } from "@/lib/format";
import type { PricePoint } from "@/lib/priceStore";
import type { PriceUpdate } from "@/lib/types";

interface MainChartProps {
  ticker: string | null;
  latest: PriceUpdate | undefined;
  points: PricePoint[];
}

const toneText = { up: "text-up", down: "text-down", flat: "text-dim" } as const;

export default function MainChart({ ticker, latest, points }: MainChartProps) {
  const price = latest?.price ?? null;
  const ref = latest?.reference_price ?? null;
  const pct = changePercent(price, ref);
  const t = tone(pct);
  let lo = Infinity;
  let hi = -Infinity;
  for (const pt of points) {
    if (pt.p < lo) lo = pt.p;
    if (pt.p > hi) hi = pt.p;
  }
  // Extra decimals when the visible range is under a dollar, so ticks stay distinct.
  const yDigits = hi - lo < 0.5 ? 3 : 2;
  const color = t === "down" ? "var(--color-down)" : t === "up" ? "var(--color-up)" : "var(--color-blue)";

  return (
    <Panel
      title={ticker ? `${ticker} price` : "Chart"}
      meta={points.length > 0 ? `${points.length} ticks since page load` : undefined}
      testId="main-chart"
      bodyClassName="flex flex-col"
    >
      {ticker ? (
        <>
          <div className="flex items-baseline gap-4 px-3 pt-2">
            <span data-testid="main-chart-ticker" className="w-wide text-[20px] font-bold text-accent">
              {ticker}
            </span>
            <span data-testid="main-chart-price" className="num text-[22px] font-semibold text-bright">
              {fmtPrice(price)}
            </span>
            <span className={`num text-[13px] ${toneText[t]}`}>
              {price != null && ref != null ? fmtSigned(price - ref) : "—"} ({fmtPct(pct)})
            </span>
            <span className="ml-auto text-[11px] text-dim">
              Session open {fmtPrice(ref)}
            </span>
          </div>
          <div className="min-h-0 flex-1 px-1 pb-1">
            {points.length < 2 ? (
              <div className="flex h-full items-center justify-center text-[12px] text-dim">Waiting for prices…</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="mainFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                      <stop offset="100%" stopColor={color} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={fmtTime}
                    stroke="var(--color-rule-strong)"
                    tick={{ fill: "var(--color-dim)", fontSize: 10 }}
                    minTickGap={48}
                  />
                  <YAxis
                    dataKey="p"
                    orientation="right"
                    domain={["auto", "auto"]}
                    tickFormatter={(v: number) => v.toFixed(yDigits)}
                    stroke="var(--color-rule-strong)"
                    tick={{ fill: "var(--color-dim)", fontSize: 10 }}
                    width={64}
                  />
                  <Tooltip
                    isAnimationActive={false}
                    contentStyle={{ background: "#19212c", border: "1px solid #2f3a48", fontSize: 12 }}
                    labelStyle={{ color: "#6f7c8e" }}
                    labelFormatter={(v) => fmtTime(Number(v))}
                    formatter={(v) => [fmtPrice(Number(v)), ticker]}
                  />
                  <Area
                    type="linear"
                    dataKey="p"
                    stroke={color}
                    strokeWidth={1.5}
                    fill="url(#mainFill)"
                    isAnimationActive={false}
                    dot={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </>
      ) : (
        <div className="flex h-full items-center justify-center text-[12px] text-dim">
          Select a ticker in the watchlist to chart it.
        </div>
      )}
    </Panel>
  );
}
