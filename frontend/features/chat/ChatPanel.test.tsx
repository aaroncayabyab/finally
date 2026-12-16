// frontend/features/chat/ChatPanel.test.tsx
// Frontend tracer for the AI copilot (CHATUI-01): "buy 1 AAPL" typed in the workstation's chat
// panel goes through sendChat to POST /api/chat, renders the user message, the assistant reply
// and its receipt, then refetches the account (PLAN.md §10). Plus the edges this slice owns: no
// receipt block for an action-free reply, plain-text rendering (T-03-03) and the send guard.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import type { ChatMessage } from "@/lib/api/types";
import { _resetChatForTests, sendChat } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { type MockRoute, mockApi } from "@/testing/mockApi";

/** PLAN.md §9 mock table, buy row, as the backend returns it. */
const BUY_REPLY: ChatMessage = {
  role: "assistant",
  content: "Buying 1 share of AAPL.",
  actions: {
    watchlist_changes: [],
    trades: [
      {
        ticker: "AAPL",
        side: "buy",
        quantity: 1,
        price: 190.0,
        status: "executed",
        error: null,
      },
    ],
  },
  created_at: "2026-12-15T14:32:00Z",
};

const PLAIN_REPLY: ChatMessage = {
  role: "assistant",
  content: "This is a mock response.",
  actions: { watchlist_changes: [], trades: [] },
  created_at: "2026-12-15T14:33:00Z",
};

function server(over: Record<string, MockRoute> = {}) {
  return mockApi({
    "GET /api/watchlist": {
      status: 200,
      body: {
        tickers: [{ ticker: "AAPL", price: 190, previous_price: 190, reference_price: 190 }],
      },
    },
    "GET /api/portfolio": {
      status: 200,
      body: { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] },
    },
    "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
    "GET /api/chat": { status: 200, body: { messages: [] } },
    "POST /api/chat": { status: 200, body: BUY_REPLY },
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

const messages = () => screen.queryAllByTestId("chat-message");

describe("chat panel", () => {
  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    _resetAccountForTests();
    _resetChatForTests();
    _resetSelectionForTests();
    _resetToastsForTests();
  });

  it("sends a typed message, renders the reply with its receipt and refetches the portfolio", async () => {
    const api = server();
    const user = userEvent.setup();
    render(<Workstation />);

    const log = screen.getByTestId("chat-log");
    expect(log).toHaveAttribute("role", "log");
    expect(log).toHaveAttribute("aria-live", "polite");
    await waitFor(() => expect(api.calls.some((c) => c.path === "/api/chat")).toBe(true));
    await screen.findByTestId("watchlist-row-AAPL");
    const portfolioGets = () =>
      api.calls.filter((c) => c.method === "GET" && c.path === "/api/portfolio").length;
    expect(portfolioGets()).toBe(1);

    await user.type(screen.getByTestId("chat-input"), "buy 1 AAPL");
    await user.click(screen.getByTestId("chat-send"));

    await waitFor(() => expect(messages()).toHaveLength(2));
    const posts = api.calls.filter((c) => c.method === "POST" && c.path === "/api/chat");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ message: "buy 1 AAPL" });
    expect(screen.getByTestId("chat-input")).toHaveValue("");

    const [mine, reply] = messages();
    expect(mine).toHaveAttribute("data-role", "user");
    expect(mine).toHaveAttribute("data-status", "sent");
    expect(mine).toHaveTextContent("buy 1 AAPL");
    expect(reply).toHaveAttribute("data-role", "assistant");
    expect(reply).toHaveTextContent("Buying 1 share of AAPL.");

    const receipts = within(reply).getAllByTestId("chat-receipt");
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toHaveAttribute("data-kind", "trade");
    expect(receipts[0]).toHaveAttribute("data-status", "executed");
    expect(receipts[0]).toHaveAttribute("data-ticker", "AAPL");
    expect(receipts[0]).toHaveTextContent("Bought 1 AAPL at $190.00");
    expect(receipts[0]).toHaveTextContent("Executed");

    await waitFor(() => expect(portfolioGets()).toBe(2));
    expect(screen.queryByTestId("chat-loading")).toBeNull();
  });

  it("renders no receipt block for a reply with no actions", async () => {
    const api = server({ "POST /api/chat": { status: 200, body: PLAIN_REPLY } });
    const user = userEvent.setup();
    render(<Workstation />);
    await waitFor(() => expect(api.calls.some((c) => c.path === "/api/chat")).toBe(true));

    await user.type(screen.getByTestId("chat-input"), "hello");
    await user.click(screen.getByTestId("chat-send"));

    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(messages()[1]).toHaveTextContent("This is a mock response.");
    expect(screen.queryByTestId("chat-receipt")).toBeNull();
    expect(within(screen.getByTestId("chat-log")).queryByRole("list")).toBeNull();
    // Nothing was executed, so the account is not refetched.
    expect(api.calls.filter((c) => c.path === "/api/portfolio")).toHaveLength(1);
  });

  it("renders history text literally, keeping newlines and creating no markup", async () => {
    const history: ChatMessage[] = [
      {
        role: "user",
        content: "<b>hi</b>\nline 2",
        actions: null,
        created_at: "2026-12-15T14:30:00Z",
      },
    ];
    server({ "GET /api/chat": { status: 200, body: { messages: history } } });
    render(<Workstation />);

    await waitFor(() => expect(messages()).toHaveLength(1));
    const log = screen.getByTestId("chat-log");
    const text = messages()[0].querySelector("p");
    expect(text?.textContent).toBe("<b>hi</b>\nline 2");
    expect(text).toHaveClass("whitespace-pre-wrap");
    expect(log.querySelector("b")).toBeNull();
  });

  it("disables Send for blank text and while a reply is pending, and never sends twice", async () => {
    const api = server();
    const user = userEvent.setup();
    render(<Workstation />);
    await waitFor(() => expect(api.calls.some((c) => c.path === "/api/chat")).toBe(true));

    const input = screen.getByTestId("chat-input");
    const send = screen.getByTestId("chat-send");
    expect(input).toHaveAttribute("maxLength", "2000");
    expect(send).toBeDisabled();
    await user.type(input, "   ");
    expect(send).toBeDisabled();
    await user.clear(input);

    const release = holdChatPosts();
    await user.type(input, "buy 1 AAPL");
    expect(send).toBeEnabled();
    await user.click(send);

    expect(await screen.findByTestId("chat-loading")).toHaveTextContent("FinAlly is thinking…");
    expect(messages()[0]).toHaveAttribute("data-status", "pending");
    await user.type(input, "buy 1 AAPL");
    expect(send).toBeDisabled();
    await user.click(send);
    // The store's own guard holds even when the button is bypassed.
    await act(() => sendChat("buy 1 AAPL"));

    const posts = () => api.calls.filter((c) => c.method === "POST" && c.path === "/api/chat");
    expect(posts()).toHaveLength(1);
    // The draft is kept while pending, so the user can send it next.
    expect(input).toHaveValue("buy 1 AAPL");

    await release();
    await waitFor(() => expect(screen.queryByTestId("chat-loading")).toBeNull());
    expect(posts()).toHaveLength(1);
    expect(messages()).toHaveLength(2);
    expect(send).toBeEnabled();
  });
});
