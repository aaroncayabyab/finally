import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Watchlist from "@/components/Watchlist";
import WatchlistRow from "@/components/WatchlistRow";
import { ApiError } from "@/lib/api";
import { PriceStore } from "@/lib/priceStore";
import type { WatchlistItem } from "@/lib/types";

const items: WatchlistItem[] = [
  { ticker: "AAPL", price: 190, previous_price: 189, reference_price: 188 },
  { ticker: "MSFT", price: null, previous_price: null, reference_price: null },
];

const rowProps = { reference: 100, points: [], selected: false, onSelect: () => {}, onRemove: () => {} };

describe("WatchlistRow price flash", () => {
  it("flashes only when the price changes, and clears after ~500ms", () => {
    vi.useFakeTimers();
    const { rerender } = render(<WatchlistRow ticker="AAPL" price={100} {...rowProps} />);
    const cell = () => screen.getByTestId("price-AAPL");
    expect(cell()).toHaveAttribute("data-flash", "none");

    rerender(<WatchlistRow ticker="AAPL" price={101} {...rowProps} />);
    expect(cell()).toHaveAttribute("data-flash", "up");
    expect(cell()).toHaveClass("flash-up");

    act(() => vi.advanceTimersByTime(600));
    expect(cell()).toHaveAttribute("data-flash", "none");

    // Same price again (a new tick with no change): no flash.
    rerender(<WatchlistRow ticker="AAPL" price={101} {...rowProps} />);
    expect(cell()).toHaveAttribute("data-flash", "none");

    rerender(<WatchlistRow ticker="AAPL" price={99.5} {...rowProps} />);
    expect(cell()).toHaveAttribute("data-flash", "down");
    expect(cell()).toHaveClass("flash-down");
    vi.useRealTimers();
  });

  it("shows price and daily change %", () => {
    render(<WatchlistRow ticker="AAPL" price={101} {...rowProps} />);
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("101.00");
    expect(screen.getByTestId("change-AAPL")).toHaveTextContent("+1.00%");
  });
});

describe("Watchlist", () => {
  const setup = (overrides: Partial<React.ComponentProps<typeof Watchlist>> = {}) => {
    const props = {
      items,
      store: new PriceStore(),
      selected: "AAPL",
      onSelect: vi.fn(),
      onAdd: vi.fn().mockResolvedValue(undefined),
      onRemove: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
    render(<Watchlist {...props} />);
    return props;
  };

  it("renders rows with the REST price before the stream arrives", () => {
    setup();
    expect(screen.getByTestId("watchlist-row-AAPL")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("190.00");
    expect(screen.getByTestId("price-MSFT")).toHaveTextContent("—");
  });

  it("prefers live stream prices", () => {
    const store = new PriceStore();
    store.ingest([{ ticker: "AAPL", price: 195, previous_price: 194, reference_price: 190, direction: "up", timestamp: "2026-01-01T00:00:00Z" }]);
    setup({ store });
    expect(screen.getByTestId("price-AAPL")).toHaveTextContent("195.00");
  });

  it("adds a normalized ticker and selects it", async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.type(screen.getByTestId("watchlist-add-input"), "pypl");
    await user.click(screen.getByTestId("watchlist-add-button"));
    expect(props.onAdd).toHaveBeenCalledWith("PYPL");
    expect(props.onSelect).toHaveBeenCalledWith("PYPL");
    expect(screen.getByTestId("watchlist-add-input")).toHaveValue("");
  });

  it("rejects malformed tickers without calling the API", async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.type(screen.getByTestId("watchlist-add-input"), "12{Enter}");
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(screen.getByTestId("watchlist-error")).toBeInTheDocument();
  });

  it("shows the API error detail when adding fails", async () => {
    const user = userEvent.setup();
    setup({ onAdd: vi.fn().mockRejectedValue(new ApiError(422, "Invalid ticker: ZZZZZZ")) });
    await user.type(screen.getByTestId("watchlist-add-input"), "ABCD{Enter}");
    expect(await screen.findByTestId("watchlist-error")).toHaveTextContent("Invalid ticker: ZZZZZZ");
  });

  it("removes a ticker without selecting it", async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.click(screen.getByTestId("watchlist-remove-MSFT"));
    expect(props.onRemove).toHaveBeenCalledWith("MSFT");
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("selects a ticker on row click", async () => {
    const user = userEvent.setup();
    const props = setup();
    await user.click(screen.getByTestId("watchlist-row-MSFT"));
    expect(props.onSelect).toHaveBeenCalledWith("MSFT");
  });
});
