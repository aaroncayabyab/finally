// frontend/components/livePrice.test.tsx
// FlashPrice flashes only on a displayed-price change outside reconnect baselines (MKT-02), and
// ChangeChip always pairs its color with a sign and glyph (02-UI-SPEC "Primitives").
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChangeChip } from "@/components/ChangeChip";
import { FlashPrice } from "@/components/FlashPrice";
import type { PriceRow } from "@/lib/api/types";
import { applyEvent, type ConnStatus, marketStore, usePrice } from "@/lib/market/marketStore";

const T0 = Date.parse("2026-12-15T15:30:00.000Z");

function row(ticker: string, price: number): PriceRow {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: price,
    direction: "flat",
    timestamp: "2026-12-15T15:30:00.000Z",
  };
}

/** Reads the live price the way a watchlist row does. */
function LiveCell({ ticker }: { ticker: string }) {
  const live = usePrice(ticker);
  return <FlashPrice price={live?.price} testId={`price-${ticker}`} />;
}

/** The stream has delivered its first event and is open. */
function started(status: ConnStatus = "connected", epoch = 1) {
  marketStore.setState({ received: true, firstTickAt: T0, lastTickAt: T0, status, epoch });
}

function setPrice(ticker: string, price: number, extra: Partial<{ epoch: number }> = {}) {
  act(() => {
    const prices = { ...marketStore.getState().prices, [ticker]: row(ticker, price) };
    marketStore.setState({ prices, ...extra });
  });
}

const cell = () => screen.getByTestId("price-AAPL");

describe("FlashPrice", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
  });

  it("renders a skeleton before the first SSE event, even with a price", () => {
    render(<FlashPrice price={190} testId="price-AAPL" />);
    expect(screen.queryByTestId("price-AAPL")).toBeNull();
    expect(document.querySelector("[data-skeleton]")).not.toBeNull();
  });

  it("renders the price after an empty first event", () => {
    render(<FlashPrice price={190} testId="price-AAPL" />);
    expect(screen.queryByTestId("price-AAPL")).toBeNull();
    // Nothing is priced, so the connect-time full state is {"prices": []} (review WR-03).
    act(() => applyEvent([], { baseline: true }));
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("$190.00");
    expect(document.querySelector("[data-skeleton]")).toBeNull();
  });

  it("does not flash on first paint after the first event", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    expect(cell()).toHaveTextContent("$192.50");
    expect(cell()).not.toHaveClass("flash-up");
    expect(cell()).not.toHaveClass("flash-down");
  });

  it("flashes up on a higher displayed price, then down on a lower one", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    setPrice("AAPL", 192.51);
    expect(cell()).toHaveClass("flash-up");
    setPrice("AAPL", 192.49);
    expect(cell()).toHaveClass("flash-down");
    expect(cell()).not.toHaveClass("flash-up");
  });

  it("restarts the flash on every consecutive same-direction change", () => {
    started();
    setPrice("AAPL", 192.51);
    render(<LiveCell ticker="AAPL" />);
    const add = vi.spyOn(cell().classList, "add");
    const remove = vi.spyOn(cell().classList, "remove");
    setPrice("AAPL", 192.52);
    setPrice("AAPL", 192.53);
    expect(add.mock.calls.filter((c) => c.includes("flash-up"))).toHaveLength(2);
    // Each restart removes the class before adding it again (remove, reflow, add).
    expect(remove.mock.calls.filter((c) => c.includes("flash-up"))).toHaveLength(2);
    expect(cell()).toHaveClass("flash-up");
  });

  it("does not flash when the displayed string is unchanged", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    setPrice("AAPL", 192.501); // a raw change that rounds to the same "$192.50"
    expect(cell()).toHaveTextContent("$192.50");
    expect(cell()).not.toHaveClass("flash-up");
    expect(cell()).not.toHaveClass("flash-down");
  });

  it("does not flash on a baseline that arrives with an epoch increment", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    setPrice("AAPL", 195.0, { epoch: 2 });
    expect(cell()).toHaveTextContent("$195.00");
    expect(cell()).not.toHaveClass("flash-up");
    // The next tick in the new epoch flashes again.
    setPrice("AAPL", 195.1);
    expect(cell()).toHaveClass("flash-up");
  });

  it.each(["reconnecting", "disconnected"] as const)(
    "pauses flashes and dims while %s",
    (status) => {
      started(status);
      setPrice("AAPL", 192.5);
      render(<LiveCell ticker="AAPL" />);
      setPrice("AAPL", 193.5);
      expect(cell()).toHaveTextContent("$193.50");
      expect(cell()).not.toHaveClass("flash-up");
      expect(cell()).toHaveClass("opacity-60");
    },
  );

  it("is not dimmed while connected", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    expect(cell()).not.toHaveClass("opacity-60");
  });

  it("removes the flash class on animationend", () => {
    started();
    setPrice("AAPL", 192.5);
    render(<LiveCell ticker="AAPL" />);
    setPrice("AAPL", 192.6);
    expect(cell()).toHaveClass("flash-up");
    fireEvent.animationEnd(cell());
    expect(cell()).not.toHaveClass("flash-up");
    expect(cell()).not.toHaveClass("flash-down");
  });
});

describe("ChangeChip", () => {
  it("shows an up change with glyph and up ink", () => {
    render(<ChangeChip price={192.5} reference={190} testId="chip" />);
    const chip = screen.getByTestId("chip");
    expect(chip).toHaveTextContent("▲ +1.32%");
    expect(chip).toHaveClass("text-up");
  });

  it("adds the signed dollar change with showDollar", () => {
    render(<ChangeChip price={192.5} reference={190} showDollar testId="chip" />);
    const chip = screen.getByTestId("chip");
    expect(chip).toHaveTextContent("+$2.50");
    expect(chip).toHaveTextContent("+1.32%");
    expect(chip.textContent?.match(/▲/g)).toHaveLength(1);
  });

  it("shows a zero change in muted ink with no glyph", () => {
    render(<ChangeChip price={190} reference={190} testId="chip" />);
    const chip = screen.getByTestId("chip");
    expect(chip.textContent).toBe("0.00%");
    expect(chip).toHaveClass("text-ink-muted");
  });

  it("shows a small down change with glyph and down ink", () => {
    render(<ChangeChip price={189.99} reference={190} testId="chip" />);
    const chip = screen.getByTestId("chip");
    expect(chip).toHaveTextContent("▼ −0.01%");
    expect(chip).toHaveClass("text-down");
  });

  it("shows the null label when there is no price", () => {
    const { rerender } = render(<ChangeChip price={null} reference={190} testId="chip" />);
    expect(screen.getByTestId("chip").textContent).toBe("—");
    expect(screen.getByTestId("chip")).toHaveClass("text-ink-muted");
    rerender(<ChangeChip price={undefined} reference={190} nullLabel="Awaiting price" testId="chip" />);
    expect(screen.getByTestId("chip").textContent).toBe("Awaiting price");
  });

  it("shows the null label when the reference is missing or zero", () => {
    const { rerender } = render(<ChangeChip price={10} reference={null} testId="chip" />);
    expect(screen.getByTestId("chip").textContent).toBe("—");
    rerender(<ChangeChip price={10} reference={0} testId="chip" />);
    expect(screen.getByTestId("chip").textContent).toBe("—");
  });
});
