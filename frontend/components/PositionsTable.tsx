"use client";

import Panel from "./Panel";
import { fmtPct, fmtPrice, fmtQty, fmtSigned, fmtUsd, tone } from "@/lib/format";
import type { LivePosition } from "@/lib/portfolio";

interface PositionsTableProps {
  positions: LivePosition[];
  selected: string | null;
  onSelect: (ticker: string) => void;
}

const toneText = { up: "text-up", down: "text-down", flat: "text-dim" } as const;

export default function PositionsTable({ positions, selected, onSelect }: PositionsTableProps) {
  return (
    <Panel title="Positions" meta={`${positions.length} open`} testId="positions" bodyClassName="overflow-auto">
      <table className="w-full border-collapse text-[12px]" data-testid="positions-table">
        <thead className="sticky top-0 bg-panel">
          <tr className="w-cond text-right text-[11px] text-dim">
            <th className="py-1 pl-3 text-left font-medium">Ticker</th>
            <th className="px-2 font-medium">Qty</th>
            <th className="px-2 font-medium">Avg cost</th>
            <th className="px-2 font-medium">Price</th>
            <th className="px-2 font-medium">Market value</th>
            <th className="px-2 font-medium">Unrealized P&amp;L</th>
            <th className="py-1 pr-3 font-medium">Change</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const t = tone(p.pnl);
            return (
              <tr
                key={p.ticker}
                data-testid={`position-row-${p.ticker}`}
                onClick={() => onSelect(p.ticker)}
                className={`num cursor-pointer border-t border-rule/70 text-right hover:bg-raised ${
                  selected === p.ticker ? "bg-raised" : ""
                }`}
              >
                <td className="w-semi py-1 pl-3 text-left font-semibold text-bright">{p.ticker}</td>
                <td className="px-2" data-testid={`position-qty-${p.ticker}`}>{fmtQty(p.quantity)}</td>
                <td className="px-2">{fmtPrice(p.avgCost)}</td>
                <td className="px-2 text-bright">{fmtPrice(p.price)}</td>
                <td className="px-2">{fmtUsd(p.marketValue)}</td>
                <td className={`px-2 ${toneText[t]}`} data-testid={`position-pnl-${p.ticker}`}>{fmtSigned(p.pnl)}</td>
                <td className={`py-1 pr-3 ${toneText[t]}`}>{fmtPct(p.pnlPercent)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {positions.length === 0 ? (
        <p className="px-3 py-4 text-[12px] text-dim" data-testid="positions-empty">
          No open positions. Use the trade bar or ask FinAlly to buy something.
        </p>
      ) : null}
    </Panel>
  );
}
