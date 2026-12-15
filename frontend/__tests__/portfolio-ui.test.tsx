import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Header from "@/components/Header";
import PositionsTable from "@/components/PositionsTable";
import TradeBar from "@/components/TradeBar";
import Heatmap from "@/components/Heatmap";
import ResetDialog from "@/components/ResetDialog";
import { ApiError } from "@/lib/api";
import type { LivePosition } from "@/lib/portfolio";

const positions: LivePosition[] = [
  { ticker: "AAPL", quantity: 10, avgCost: 190, price: 192.5, marketValue: 1925, pnl: 25, pnlPercent: 1.3158 },
  { ticker: "TSLA", quantity: 0.5, avgCost: 250, price: 240, marketValue: 120, pnl: -5, pnlPercent: -4 },
];

describe("Header", () => {
  it("shows total value, cash and connection state", () => {
    render(
      <Header
        totalValue={10025}
        cash={8100}
        unrealizedPnl={25}
        costBasis={1900}
        connection="reconnecting"
        chatOpen
        onToggleChat={() => {}}
        onReset={() => {}}
      />,
    );
    expect(screen.getByTestId("header-total-value")).toHaveTextContent("$10,025.00");
    expect(screen.getByTestId("header-cash")).toHaveTextContent("$8,100.00");
    expect(screen.getByTestId("header-unrealized-pnl")).toHaveTextContent("+$25.00");
    expect(screen.getByTestId("connection-status")).toHaveAttribute("data-state", "reconnecting");
  });
});

describe("PositionsTable", () => {
  it("renders each position with P&L", () => {
    render(<PositionsTable positions={positions} selected={null} onSelect={() => {}} />);
    expect(screen.getByTestId("position-qty-TSLA")).toHaveTextContent("0.5");
    expect(screen.getByTestId("position-pnl-AAPL")).toHaveTextContent("+$25.00");
    expect(screen.getByTestId("position-pnl-TSLA")).toHaveTextContent("−$5.00");
    expect(screen.getByTestId("position-row-AAPL")).toHaveTextContent("+1.32%");
  });

  it("shows an empty state", () => {
    render(<PositionsTable positions={[]} selected={null} onSelect={() => {}} />);
    expect(screen.getByTestId("positions-empty")).toBeInTheDocument();
  });
});

describe("Heatmap", () => {
  it("shows an empty state with no positions", () => {
    render(<Heatmap positions={[]} onSelect={() => {}} />);
    expect(screen.getByTestId("heatmap-empty")).toBeInTheDocument();
  });
});

describe("TradeBar", () => {
  const result = { ticker: "AAPL", side: "buy" as const, quantity: 2, price: 190, executed_at: "x", cash_balance: 9620 };

  it("submits a buy and confirms the fill", async () => {
    const onTrade = vi.fn().mockResolvedValue(result);
    const user = userEvent.setup();
    render(<TradeBar ticker="AAPL" onTickerChange={() => {}} onTrade={onTrade} />);
    await user.clear(screen.getByTestId("trade-quantity"));
    await user.type(screen.getByTestId("trade-quantity"), "2");
    await user.click(screen.getByTestId("trade-buy"));
    expect(onTrade).toHaveBeenCalledWith("AAPL", 2, "buy");
    expect(await screen.findByTestId("trade-success")).toHaveTextContent("Bought 2 AAPL at 190.00");
  });

  it("shows the backend's 400 detail on a rejected sell", async () => {
    const onTrade = vi.fn().mockRejectedValue(new ApiError(400, "Insufficient shares"));
    const user = userEvent.setup();
    render(<TradeBar ticker="AAPL" onTickerChange={() => {}} onTrade={onTrade} />);
    await user.click(screen.getByTestId("trade-sell"));
    expect(onTrade).toHaveBeenCalledWith("AAPL", 1, "sell");
    expect(await screen.findByTestId("trade-error")).toHaveTextContent("Insufficient shares");
  });

  it("validates quantity before calling the API", async () => {
    const onTrade = vi.fn();
    const user = userEvent.setup();
    render(<TradeBar ticker="AAPL" onTickerChange={() => {}} onTrade={onTrade} />);
    await user.clear(screen.getByTestId("trade-quantity"));
    await user.type(screen.getByTestId("trade-quantity"), "-3");
    await user.click(screen.getByTestId("trade-buy"));
    expect(onTrade).not.toHaveBeenCalled();
    expect(screen.getByTestId("trade-error")).toBeInTheDocument();
  });
});

describe("ResetDialog", () => {
  it("confirms and cancels", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(<ResetDialog open busy={false} error={null} onConfirm={onConfirm} onCancel={onCancel} />);
    await user.click(screen.getByTestId("reset-confirm"));
    await user.click(screen.getByTestId("reset-cancel"));
    await user.keyboard("{Escape}");
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
