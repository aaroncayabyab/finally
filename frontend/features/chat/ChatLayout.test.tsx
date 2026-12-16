// frontend/features/chat/ChatLayout.test.tsx
// Where the chat lives (03-UI-SPEC "Layout", CHATUI-01/02): from 1280 px up a docked 360 px panel
// that collapses to a persisted 48 px rail; below 1280 px a modal drawer opened from the header
// toggle. Rendered through the whole Workstation, with matchMedia and localStorage stubbed.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { _resetChatForTests, chatStore } from "@/lib/chat/chatStore";
import { _resetChatLayoutForTests, COLLAPSE_KEY } from "@/lib/chat/chatLayoutStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { desktop, stubMatchMedia } from "@/testing/media";
import { type MockRoute, mockApi } from "@/testing/mockApi";

function server(over: Record<string, MockRoute> = {}) {
  return mockApi({
    "GET /api/watchlist": { status: 200, body: { tickers: [] } },
    "GET /api/portfolio": {
      status: 200,
      body: { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] },
    },
    "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    "GET /api/chat": { status: 200, body: { messages: [] } },
    ...over,
  });
}

/** Render the shell and wait until the conversation has loaded, so the composer is enabled. */
async function renderShell() {
  const view = render(<Workstation />);
  await screen.findByTestId("chat-empty");
  return view;
}

function resetAll() {
  _resetPriceStreamForTests();
  marketStore.setState(marketStore.getInitialState(), true);
  _resetAccountForTests();
  _resetChatForTests();
  _resetSelectionForTests();
  _resetToastsForTests();
  localStorage.clear();
  _resetChatLayoutForTests();
}

describe("chat layout from 1280 px up", () => {
  beforeEach(() => {
    resetAll();
    stubMatchMedia(desktop);
  });

  it("docks the expanded chat panel in the chat slot by default", async () => {
    server();
    await renderShell();

    const slot = screen.getByTestId("chat-slot");
    const panel = within(slot).getByTestId("chat-panel");
    expect(panel.className.includes("w-[360px]")).toBe(true);
    expect(within(panel).getByTestId("chat-collapse")).toHaveAccessibleName(
      "Collapse FinAlly AI",
    );
    expect(screen.queryByTestId("chat-rail")).toBeNull();
    expect(screen.queryByTestId("chat-drawer")).toBeNull();
  });

  it("collapses to the rail with focus on expand, and expands with focus on the textarea", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();

    await user.click(screen.getByTestId("chat-collapse"));
    const slot = screen.getByTestId("chat-slot");
    const rail = within(slot).getByTestId("chat-rail");
    expect(screen.queryByTestId("chat-panel")).toBeNull();
    expect(rail).toHaveClass("w-12");
    const expand = within(rail).getByTestId("chat-expand");
    expect(expand).toHaveAccessibleName("Expand FinAlly AI");
    expect(expand).toHaveFocus();
    expect(localStorage.getItem(COLLAPSE_KEY)).toBe("true");

    await user.click(expand);
    expect(within(slot).getByTestId("chat-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-rail")).toBeNull();
    expect(screen.getByTestId("chat-input")).toHaveFocus();
    expect(localStorage.getItem(COLLAPSE_KEY)).toBe("false");
  });

  it("keeps the rail across a remount and moves no focus on the first paint", async () => {
    server();
    const user = userEvent.setup();
    const first = await renderShell();
    await user.click(screen.getByTestId("chat-collapse"));
    first.unmount();

    render(<Workstation />);
    const rail = await screen.findByTestId("chat-rail");
    expect(screen.queryByTestId("chat-panel")).toBeNull();
    expect(within(rail).getByTestId("chat-expand")).not.toHaveFocus();
  });

  it("starts expanded when the stored flag is anything but 'true'", async () => {
    localStorage.setItem(COLLAPSE_KEY, "yes");
    server();
    await renderShell();
    expect(screen.getByTestId("chat-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-rail")).toBeNull();
  });

  it("shows a replying spinner in the rail while a reply is pending", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(screen.getByTestId("chat-collapse"));

    const rail = screen.getByTestId("chat-rail");
    expect(within(rail).queryByRole("status")).toBeNull();

    act(() => chatStore.setState({ pending: true }));
    const status = within(rail).getByRole("status", { name: "FinAlly is replying" });
    expect(status.querySelector("svg")).toHaveClass("animate-spin", "motion-reduce:animate-none");

    act(() => chatStore.setState({ pending: false }));
    expect(within(rail).queryByRole("status")).toBeNull();
  });
});
