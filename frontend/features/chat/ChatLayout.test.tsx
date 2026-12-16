// frontend/features/chat/ChatLayout.test.tsx
// Where the chat lives (03-UI-SPEC "Layout", CHATUI-01/02): from 1280 px up a docked 360 px panel
// that collapses to a persisted 48 px rail; below 1280 px a modal drawer opened from the header
// toggle. Rendered through the whole Workstation, with matchMedia and localStorage stubbed.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import { _resetChatForTests, chatStore } from "@/lib/chat/chatStore";
import {
  _resetChatLayoutForTests,
  COLLAPSE_KEY,
  chatLayoutStore,
} from "@/lib/chat/chatLayoutStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { changeMatchMedia, desktop, narrow, stubMatchMedia } from "@/testing/media";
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
    "POST /api/chat": {
      status: 200,
      body: {
        role: "assistant",
        content: "This is a mock response.",
        actions: { watchlist_changes: [], trades: [] },
        created_at: "2026-12-15T14:33:00Z",
      },
    },
    ...over,
  });
}

/** Hold every POST /api/chat response until the returned release is called. */
function holdChatPosts() {
  const inner = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await inner(input, init);
    if ((init?.method ?? "GET").toUpperCase() === "POST") await gate;
    return response;
  });
  return () =>
    act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 0));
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
    expect(panel).toHaveClass("h-full", "w-[360px]");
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

describe("chat layout below 1280 px", () => {
  beforeEach(() => {
    resetAll();
    stubMatchMedia(narrow);
  });

  const drawer = () => screen.getByTestId("chat-drawer") as HTMLDialogElement;
  const toggle = () => screen.getByTestId("chat-toggle");

  it("leaves the chat slot empty and keeps the closed drawer outside it", async () => {
    server();
    await renderShell();

    expect(screen.getByTestId("chat-slot")).toBeEmptyDOMElement();
    expect(drawer().open).toBe(false);
    expect(drawer()).toHaveAttribute("id", "chat-drawer");
    expect(screen.getByTestId("chat-slot").contains(drawer())).toBe(false);
    // One panel, kept mounted inside the closed drawer.
    expect(screen.getAllByTestId("chat-panel")).toHaveLength(1);
    expect(within(drawer()).getByTestId("chat-panel")).toBeInTheDocument();
  });

  it("opens the drawer from the header toggle and focuses the textarea", async () => {
    server();
    const user = userEvent.setup();
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    await renderShell();

    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle());

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(drawer().open).toBe(true);
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("chat-input")).toHaveFocus();
    expect(drawer()).toHaveClass("drawer-enter", "w-[360px]", "max-w-[calc(100vw-32px)]");
    // Labelled by the panel title.
    const labelId = drawer().getAttribute("aria-labelledby") ?? "";
    expect(document.getElementById(labelId)).toHaveTextContent("FinAlly AI");
    expect(within(drawer()).getByTestId("chat-close")).toHaveAccessibleName("Close FinAlly AI");
    showModal.mockRestore();
  });

  it("closes on Esc and returns focus to the toggle", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(toggle());

    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      drawer().dispatchEvent(cancel);
    });

    expect(cancel.defaultPrevented).toBe(true);
    expect(drawer().open).toBe(false);
    expect(chatLayoutStore.getState().drawerOpen).toBe(false);
    expect(toggle()).toHaveFocus();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
  });

  it("closes from the close button and returns focus to the toggle", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(toggle());

    await user.click(screen.getByTestId("chat-close"));
    expect(drawer().open).toBe(false);
    expect(toggle()).toHaveFocus();
  });

  it("closes on a click on the scrim, but not on a click inside the panel", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(toggle());

    fireEvent.click(screen.getByTestId("chat-log"));
    expect(drawer().open).toBe(true);

    // The dialog element itself is the target only outside its content: the backdrop.
    fireEvent.click(drawer());
    expect(drawer().open).toBe(false);
    expect(toggle()).toHaveFocus();
  });

  it("keeps a pending reply going when the drawer closes", async () => {
    const api = server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(toggle());

    const release = holdChatPosts();
    await user.type(screen.getByTestId("chat-input"), "hello");
    await user.click(screen.getByTestId("chat-send"));
    expect(chatStore.getState().pending).toBe(true);
    expect(toggle()).toHaveAccessibleName("Open FinAlly AI (replying)");

    await user.click(screen.getByTestId("chat-close"));
    expect(chatStore.getState().pending).toBe(true);

    await release();
    await waitFor(() => expect(chatStore.getState().pending).toBe(false));
    expect(chatStore.getState().items).toHaveLength(2);
    expect(api.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(toggle()).toHaveAccessibleName("Open FinAlly AI");
  });

  it("hands the conversation to the docked panel when the viewport grows past 1280 px", async () => {
    server();
    const user = userEvent.setup();
    await renderShell();
    await user.click(toggle());
    await user.type(screen.getByTestId("chat-input"), "draft");

    act(() => changeMatchMedia(desktop));

    expect(chatLayoutStore.getState().drawerOpen).toBe(false);
    expect(screen.queryByTestId("chat-drawer")).toBeNull();
    const slot = screen.getByTestId("chat-slot");
    expect(within(slot).getByTestId("chat-panel")).toBeInTheDocument();
    expect(screen.getAllByTestId("chat-panel")).toHaveLength(1);

    // Back below 1280 px the drawer starts closed.
    act(() => changeMatchMedia(narrow));
    expect(screen.getByTestId("chat-slot")).toBeEmptyDOMElement();
    expect(drawer().open).toBe(false);
  });
});
