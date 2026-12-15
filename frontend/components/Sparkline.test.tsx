// frontend/components/Sparkline.test.tsx
// The sparkline reads its ticker's shared series and recomputes its path only when that
// series changes (02-UI-SPEC "Charts", Sparkline row).
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Sparkline } from "@/components/Sparkline";
import { marketStore } from "@/lib/market/marketStore";
import type { Point } from "@/lib/market/series";
import { sparkPath } from "@/lib/market/sparkPath";

vi.mock("@/lib/market/sparkPath", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/market/sparkPath")>();
  return { ...actual, sparkPath: vi.fn(actual.sparkPath) };
});

const pts = (...vs: number[]): Point[] => vs.map((v, i) => ({ t: i * 500, v }));

function setSeries(series: Record<string, readonly Point[]>) {
  act(() => {
    marketStore.setState({ series: { ...marketStore.getState().series, ...series } });
  });
}

describe("Sparkline", () => {
  beforeEach(() => {
    marketStore.setState(marketStore.getInitialState(), true);
    vi.mocked(sparkPath).mockClear();
  });

  it("renders a dashed midline placeholder and no path with fewer than 2 points", () => {
    setSeries({ AAPL: pts(190) });
    render(<Sparkline ticker="AAPL" />);
    const svg = screen.getByTestId("sparkline-AAPL");
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 72 24");
    expect(svg.querySelector("path")).toBeNull();
    const line = svg.querySelector("line");
    expect(line).not.toBeNull();
    expect(line).toHaveAttribute("y1", "12");
    expect(line).toHaveAttribute("y2", "12");
    expect(line?.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(line).toHaveClass("text-border");
  });

  it("renders the placeholder for a ticker with no series", () => {
    render(<Sparkline ticker="ZZZZ" />);
    const svg = screen.getByTestId("sparkline-ZZZZ");
    expect(svg.querySelector("path")).toBeNull();
    expect(svg.querySelector("line")).not.toBeNull();
  });

  it.each([
    ["up", [1, 2], "text-up"],
    ["down", [2, 1], "text-down"],
    ["flat", [1, 3, 1], "text-ink-muted"],
  ] as const)("draws a %s path with the matching ink", (_name, values, ink) => {
    setSeries({ AAPL: pts(...values) });
    render(<Sparkline ticker="AAPL" />);
    const svg = screen.getByTestId("sparkline-AAPL");
    expect(svg.querySelector("line")).toBeNull();
    const path = svg.querySelector("path");
    expect(path).not.toBeNull();
    expect(path).toHaveAttribute("fill", "none");
    expect(path).toHaveAttribute("stroke", "currentColor");
    expect(path).toHaveAttribute("vector-effect", "non-scaling-stroke");
    expect(path?.getAttribute("d")).toMatch(/^M/);
    expect(path).toHaveClass(ink);
  });

  it("is hidden from assistive tech", () => {
    render(<Sparkline ticker="AAPL" />);
    expect(screen.getByTestId("sparkline-AAPL")).toHaveAttribute("aria-hidden", "true");
  });

  it("recomputes its path only when its own series changes", () => {
    setSeries({ AAPL: pts(1, 2), NVDA: pts(5, 6) });
    render(<Sparkline ticker="AAPL" />);
    const callsFor = () => vi.mocked(sparkPath).mock.calls.length;
    const afterMount = callsFor();
    expect(afterMount).toBeGreaterThanOrEqual(1);

    setSeries({ NVDA: pts(5, 6, 7) }); // another ticker moves
    expect(callsFor()).toBe(afterMount);

    setSeries({ AAPL: pts(1, 2, 3) }); // this ticker moves
    expect(callsFor()).toBe(afterMount + 1);
  });
});
