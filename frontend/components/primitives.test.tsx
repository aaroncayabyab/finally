// frontend/components/primitives.test.tsx
// Layout and control primitives carry the fills, states and accessible attributes the panels use.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plus, X } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { Button, IconButton } from "./Button";
import { Input } from "./Input";
import { Panel, PanelState } from "./Panel";
import { Skeleton } from "./Skeleton";

describe("Button", () => {
  it("gives buy, sell and submit their fills", () => {
    render(
      <>
        <Button variant="buy">Buy</Button>
        <Button variant="sell">Sell</Button>
        <Button variant="submit">Add</Button>
      </>,
    );
    const buy = screen.getByRole("button", { name: "Buy" });
    expect(buy).toHaveClass("bg-up", "text-bg");
    expect(screen.getByRole("button", { name: "Sell" })).toHaveClass("bg-down", "text-bg");
    expect(screen.getByRole("button", { name: "Add" })).toHaveClass("bg-submit", "text-white");
  });

  it("defaults to type=button so it never submits a form by accident", () => {
    render(<Button variant="ghost">Cancel</Button>);
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveAttribute("type", "button");
  });

  it("keeps an explicit submit type", () => {
    render(
      <Button variant="submit" type="submit">
        Add ticker
      </Button>,
    );
    expect(screen.getByRole("button", { name: "Add ticker" })).toHaveAttribute("type", "submit");
  });

  it("is disabled, busy and shows its progressive label while loading", () => {
    render(
      <Button variant="buy" icon={<Plus data-testid="icon" />} loading loadingLabel="Buying…">
        Buy AAPL
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Buying…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Buy AAPL")).toBeNull();
    expect(screen.queryByTestId("icon")).toBeNull();
    expect(button.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("is not busy when idle", () => {
    render(<Button variant="sell">Sell</Button>);
    const button = screen.getByRole("button", { name: "Sell" });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute("aria-busy");
  });

  it("lets a caller class override a variant class", () => {
    render(
      <Button variant="ghost" className="px-6">
        Wide
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Wide" });
    expect(button).toHaveClass("px-6");
    expect(button).not.toHaveClass("px-3");
  });
});

describe("IconButton", () => {
  it("exposes its accessible name and calls onClick", async () => {
    const onClick = vi.fn();
    render(<IconButton aria-label="Remove AAPL from watchlist" icon={<X />} onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Remove AAPL from watchlist" });
    expect(button).toHaveClass("size-6", "pointer-coarse:size-11");
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("Input", () => {
  it("marks an invalid field with aria-invalid and the down border", () => {
    render(<Input aria-label="Ticker" invalid mono />);
    const input = screen.getByRole("textbox", { name: "Ticker" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveClass("border-down", "font-mono");
  });

  it("is not marked invalid by default and uses the 40 px height at lg", () => {
    render(<Input aria-label="Qty" size="lg" />);
    const input = screen.getByRole("textbox", { name: "Qty" });
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveClass("h-10");
  });
});

describe("Panel", () => {
  it("renders the title and count and labels the section by the title", () => {
    render(
      <Panel title="Positions" count={3} testId="positions-table">
        <p>rows</p>
      </Panel>,
    );
    const region = screen.getByRole("region", { name: "Positions" });
    expect(region).toHaveAttribute("data-testid", "positions-table");
    expect(screen.getByRole("heading", { name: "Positions" })).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("rows").parentElement).toHaveClass("p-4");
  });

  it("drops the body padding when flush", () => {
    render(
      <Panel title="Watchlist" flush>
        <p>list</p>
      </Panel>,
    );
    expect(screen.getByText("list").parentElement).not.toHaveClass("p-4");
  });
});

describe("PanelState", () => {
  it("renders heading, body and a Retry action that calls onClick", async () => {
    const onClick = vi.fn();
    render(
      <PanelState
        heading="Couldn't load your portfolio."
        body="Check that the server is running, then retry."
        action={{ label: "Retry", onClick }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Couldn't load your portfolio." })).toBeVisible();
    expect(screen.getByText("Check that the server is running, then retry.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("is not a live region", () => {
    const { container } = render(<PanelState heading="No positions yet" />);
    expect(container.querySelector("[aria-live]")).toBeNull();
    expect(container.querySelector("[role=status]")).toBeNull();
  });
});

describe("Skeleton", () => {
  it("is hidden from assistive tech and shimmers", () => {
    const { container } = render(<Skeleton className="h-7 w-30" />);
    const block = container.firstElementChild;
    expect(block).toHaveAttribute("aria-hidden", "true");
    expect(block).toHaveClass("animate-shimmer", "bg-raised", "h-7", "w-30");
  });
});
