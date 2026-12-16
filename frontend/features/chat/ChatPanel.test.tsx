// frontend/features/chat/ChatPanel.test.tsx
// Frontend tracer for the AI copilot (CHATUI-01): "buy 1 AAPL" typed in the workstation's chat
// panel goes through sendChat to POST /api/chat, renders the user message, the assistant reply
// and its receipt, then refetches the account (PLAN.md §10). Plus the edges this slice owns: no
// receipt block for an action-free reply, plain-text rendering (T-03-03) and the send guard.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Panel } from "@/components/Panel";
import { Workstation } from "@/features/Workstation";
import { _resetAccountForTests } from "@/lib/account/accountStore";
import type { ChatMessage } from "@/lib/api/types";
import { _resetChatLayoutForTests } from "@/lib/chat/chatLayoutStore";
import {
  _resetChatForTests,
  type ChatItem,
  type ChatState,
  chatStore,
  sendChat,
} from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetPriceStreamForTests } from "@/lib/market/priceStream";
import { _resetSelectionForTests } from "@/lib/ui/selectionStore";
import { _resetToastsForTests } from "@/lib/ui/toastStore";
import { desktop, stubMatchMedia } from "@/testing/media";
import { type MockRoute, mockApi } from "@/testing/mockApi";

import { ChatPanel } from "./ChatPanel";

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
    // The tracer runs against the docked panel (1280 px and up), expanded.
    localStorage.clear();
    _resetChatLayoutForTests();
    stubMatchMedia(desktop);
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

// --- panel states (03-UI-SPEC "Message list", "Unavailable notice") ---

/** The store clock for these tests: 18:00 UTC on Dec 15 (vitest runs with TZ=UTC). */
const NOW = Date.parse("2026-12-15T18:00:00Z");
const UNAVAILABLE_DETAIL =
  "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. Everything else works without it.";
const UNAVAILABLE_BODY =
  "Add OPENAI_API_KEY to the .env file in the project root, restart FinAlly, then reload this page. Trading, charts and the watchlist work without it.";

let nextTestId = 1000;

function chatItem(message: ChatMessage, over: Partial<ChatItem> = {}): ChatItem {
  return { id: nextTestId++, message, status: "sent", error: null, retryable: false, ...over };
}

const userMessage = (content: string, created_at = "2026-12-15T14:30:00Z"): ChatMessage => ({
  role: "user",
  content,
  actions: null,
  created_at,
});

function seed(state: Partial<ChatState>) {
  chatStore.setState({ history: "ready", now: NOW, ...state });
}

/** Only the chat routes: the panel alone fetches nothing else. */
function chatServer(over: Record<string, MockRoute> = {}) {
  return mockApi({
    "GET /api/chat": { status: 200, body: { messages: [] } },
    "POST /api/chat": { status: 200, body: PLAIN_REPLY },
    ...over,
  });
}

describe("chat panel states", () => {
  beforeEach(() => {
    _resetChatForTests();
  });

  it("renders the conversation oldest first with roles, avatar marks and timestamps", () => {
    seed({
      items: [
        chatItem(userMessage("earlier question", "2026-12-14T09:05:00Z")),
        chatItem(userMessage("buy 1 AAPL")),
        chatItem({ ...BUY_REPLY, created_at: "2026-12-15T14:30:00Z" }),
      ],
    });
    render(<ChatPanel />);

    const rows = messages();
    expect(rows.map((r) => r.dataset.role)).toEqual(["user", "user", "assistant"]);
    expect(rows.every((r) => r.dataset.status === "sent")).toBe(true);

    const earlier = within(rows[0]).getByText("Dec 14, 09:05");
    expect(earlier.tagName).toBe("TIME");
    expect(earlier).toHaveAttribute("dateTime", "2026-12-14T09:05:00Z");
    expect(within(rows[1]).getByText("14:30").tagName).toBe("TIME");

    const assistant = rows[2];
    expect(assistant).toHaveTextContent("Buying 1 share of AAPL.");
    expect(within(assistant).getByText("14:30").tagName).toBe("TIME");
    expect(assistant.querySelector("svg.lucide-sparkles")).toHaveAttribute("aria-hidden", "true");
    expect(within(assistant).getAllByTestId("chat-receipt")).toHaveLength(1);
    // User messages carry no avatar mark and no receipts.
    expect(rows[1].querySelector("svg.lucide-sparkles")).toBeNull();
  });

  it("renders markup, emoji and long words literally as wrapping plain text", () => {
    const long = "A".repeat(400);
    const content = `<b>hi</b> <img src=x onerror=alert(1)> 🚀📈\n${long}`;
    seed({
      items: [
        chatItem(userMessage(content)),
        chatItem({ ...PLAIN_REPLY, content: `<i>reply</i> ✅\n${long}` }),
      ],
    });
    render(<ChatPanel />);

    const [mine, reply] = messages();
    const log = screen.getByTestId("chat-log");
    expect(log.querySelector("b, i, img")).toBeNull();
    const mineText = mine.querySelector("p");
    expect(mineText?.textContent).toBe(content);
    expect(mineText).toHaveClass("whitespace-pre-wrap", "[overflow-wrap:anywhere]");
    const replyText = reply.querySelector("p");
    expect(replyText?.textContent).toBe(`<i>reply</i> ✅\n${long}`);
    expect(replyText).toHaveClass("whitespace-pre-wrap", "[overflow-wrap:anywhere]");
  });

  it("shows three hidden skeleton message shapes inside the log while history loads", () => {
    seed({ history: "loading" });
    render(<ChatPanel />);

    const log = screen.getByTestId("chat-log");
    const shapes = within(log).getAllByTestId("chat-skeleton");
    expect(shapes).toHaveLength(3);
    for (const shape of shapes) expect(shape).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByTestId("chat-empty")).toBeNull();
  });

  it("shows the history error with a Retry that loads the conversation again", async () => {
    const api = chatServer({
      "GET /api/chat": { status: 200, body: { messages: [userMessage("from the server")] } },
    });
    const user = userEvent.setup();
    seed({ history: "error" });
    render(<ChatPanel />);

    const error = screen.getByTestId("chat-history-error");
    expect(within(screen.getByTestId("chat-log")).getByTestId("chat-history-error")).toBe(error);
    expect(within(error).getByRole("heading")).toHaveTextContent("Couldn't load the conversation");
    expect(error).toHaveTextContent("Check that FinAlly is running, then retry.");

    await user.click(within(error).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(api.calls.filter((c) => c.method === "GET" && c.path === "/api/chat")).toHaveLength(1);
    expect(screen.queryByTestId("chat-history-error")).toBeNull();
  });

  it("shows the empty state with the avatar mark and the copy when there is no history", () => {
    seed({ items: [] });
    render(<ChatPanel />);

    const empty = within(screen.getByTestId("chat-log")).getByTestId("chat-empty");
    expect(within(empty).getByRole("heading")).toHaveTextContent("Your AI trading copilot");
    expect(empty).toHaveTextContent(
      "Ask about your portfolio, or tell FinAlly what to trade. Try “Buy 10 NVDA” or “Add PYPL to my watchlist.” Trades run right away, with no confirmation step.",
    );
    expect(empty.querySelector("svg.lucide-sparkles")).not.toBeNull();
  });

  it("shows a pending message without a timestamp and the thinking row", () => {
    seed({
      items: [chatItem(userMessage("buy 1 AAPL"), { status: "pending" })],
      pending: true,
    });
    render(<ChatPanel />);

    const [mine] = messages();
    expect(mine).toHaveAttribute("data-status", "pending");
    expect(mine.querySelector("time")).toBeNull();
    const loading = screen.getByTestId("chat-loading");
    expect(loading).toHaveTextContent("FinAlly is thinking…");
    expect(loading.querySelector("svg.lucide-sparkles")).not.toBeNull();
  });

  it("marks a failed message with the error verbatim and retries it with one POST", async () => {
    const api = chatServer();
    const user = userEvent.setup();
    const detail = "The AI assistant couldn't respond. Nothing was executed. Try again.";
    seed({
      items: [
        chatItem(userMessage("buy 1 AAPL"), { status: "failed", error: detail, retryable: true }),
      ],
    });
    render(<ChatPanel />);

    const [mine] = messages();
    expect(mine).toHaveAttribute("data-status", "failed");
    expect(mine.querySelector("p")).toHaveClass("border-down");
    const error = within(mine).getByTestId("chat-error");
    expect(error).toHaveAttribute("role", "alert");
    expect(error).toHaveTextContent(detail);

    await user.click(within(mine).getByTestId("chat-retry"));
    await waitFor(() => expect(messages()).toHaveLength(2));
    const posts = api.calls.filter((c) => c.method === "POST" && c.path === "/api/chat");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ message: "buy 1 AAPL" });
    expect(screen.queryByTestId("chat-error")).toBeNull();
  });

  it("disables Retry while another request is pending", () => {
    seed({
      items: [
        chatItem(userMessage("first"), { status: "failed", error: "x", retryable: true }),
        chatItem(userMessage("second"), { status: "pending" }),
      ],
      pending: true,
    });
    render(<ChatPanel />);
    expect(screen.getByTestId("chat-retry")).toBeDisabled();
  });

  it.each([
    [409, "Another message is still being processed. Try again in a moment."],
    [502, "The AI assistant couldn't respond. Nothing was executed. Try again."],
    [504, "The AI assistant took too long to respond. Nothing was executed. Try again."],
    [422, "Message must be 1 to 2000 characters"],
  ])("shows a %i send failure verbatim with Retry and refetches nothing", async (status, detail) => {
    const api = chatServer({ "POST /api/chat": { status, body: { detail } } });
    seed({ items: [] });
    render(<ChatPanel />);

    await act(() => sendChat("buy 1 AAPL"));
    const [mine] = messages();
    expect(mine).toHaveAttribute("data-status", "failed");
    expect(within(mine).getByTestId("chat-error")).toHaveTextContent(detail);
    expect(within(mine).getByTestId("chat-retry")).toBeEnabled();
    expect(api.calls.filter((c) => c.path !== "/api/chat")).toHaveLength(0);
  });

  it("shows a 503 failure without Retry and the unavailable panel state in an empty conversation", () => {
    seed({
      items: [
        chatItem(userMessage("hello"), {
          status: "failed",
          error: UNAVAILABLE_DETAIL,
          retryable: false,
        }),
      ],
      unavailable: UNAVAILABLE_DETAIL,
    });
    render(<ChatPanel />);

    const notice = within(screen.getByTestId("chat-log")).getByTestId("chat-unavailable");
    expect(within(notice).getByRole("heading")).toHaveTextContent("AI chat needs an API key");
    expect(notice).toHaveTextContent(UNAVAILABLE_BODY);
    expect(screen.queryByTestId("chat-empty")).toBeNull();

    const [mine] = messages();
    expect(within(mine).getByTestId("chat-error")).toHaveTextContent(UNAVAILABLE_DETAIL);
    expect(within(mine).queryByTestId("chat-retry")).toBeNull();
  });

  it("pins a compact unavailable bar between the log and the composer when a conversation exists", () => {
    seed({
      items: [chatItem(userMessage("buy 1 AAPL")), chatItem(BUY_REPLY)],
      unavailable: UNAVAILABLE_DETAIL,
    });
    render(<ChatPanel />);

    const bar = screen.getByTestId("chat-unavailable");
    const log = screen.getByTestId("chat-log");
    expect(log).not.toContainElement(bar);
    expect(bar).toHaveAttribute("role", "status");
    expect(bar).toHaveTextContent(UNAVAILABLE_BODY);
    expect(bar.querySelector("svg.lucide-key-round")).not.toBeNull();
    expect(log.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      bar.compareDocumentPosition(screen.getByTestId("chat-input")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("puts the avatar mark before the panel title and accepts a title id", () => {
    seed({ items: [] });
    render(<ChatPanel titleId="chat-title" />);

    const panel = screen.getByTestId("chat-panel");
    const heading = within(panel).getByRole("heading", { level: 2, name: "FinAlly AI" });
    expect(heading).toHaveAttribute("id", "chat-title");
    expect(panel).toHaveAttribute("aria-labelledby", "chat-title");
    const mark = panel.querySelector("svg.lucide-sparkles");
    expect(mark).not.toBeNull();
    expect(mark!.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the newest message in view by the auto-scroll rules", () => {
    let height = 500;
    const proto = HTMLElement.prototype;
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => height });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => 100 });
    try {
      seed({ items: [chatItem(userMessage("first")), chatItem(PLAIN_REPLY)] });
      render(<ChatPanel />);
      const log = screen.getByTestId("chat-log");
      // The first history render jumps to the bottom.
      expect(log.scrollTop).toBe(500);

      // Scrolled well up: a reply arriving does not move the list.
      height = 1000;
      log.scrollTop = 200;
      fireEvent.scroll(log);
      act(() => chatStore.setState((s) => ({ items: [...s.items, chatItem(PLAIN_REPLY)] })));
      expect(log.scrollTop).toBe(200);

      // Sending always scrolls to the bottom.
      height = 1200;
      act(() =>
        chatStore.setState((s) => ({
          items: [...s.items, chatItem(userMessage("next"), { status: "pending" })],
          pending: true,
        })),
      );
      expect(log.scrollTop).toBe(1200);

      // Within 48 px of the bottom: the reply scrolls into view.
      height = 1300;
      log.scrollTop = 1160; // 1300 - 1160 - 100 = 40 px from the bottom
      fireEvent.scroll(log);
      act(() =>
        chatStore.setState((s) => ({
          items: [...s.items, chatItem(PLAIN_REPLY)],
          pending: false,
        })),
      );
      expect(log.scrollTop).toBe(1300);
    } finally {
      delete (proto as unknown as Record<string, unknown>).scrollHeight;
      delete (proto as unknown as Record<string, unknown>).clientHeight;
    }
  });
});

describe("Panel title icon and id", () => {
  it("renders the icon hidden before the title and uses the given title id", () => {
    render(
      <Panel title="Watchlist" titleIcon={<svg data-testid="title-icon" />} titleId="wl-title">
        body
      </Panel>,
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Watchlist" });
    expect(heading.id).toBe("wl-title");
    expect(heading.closest("section")).toHaveAttribute("aria-labelledby", "wl-title");
    const icon = screen.getByTestId("title-icon");
    expect(icon.parentElement).toHaveAttribute("aria-hidden", "true");
    expect(icon.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps a generated title id and no icon slot by default", () => {
    const { container } = render(<Panel title="Positions">body</Panel>);
    const heading = screen.getByRole("heading", { level: 2, name: "Positions" });
    expect(heading.id).not.toBe("");
    expect(container.querySelector("section")).toHaveAttribute("aria-labelledby", heading.id);
    expect(container.querySelector("[aria-hidden]")).toBeNull();
  });
});

describe("chat panel composer", () => {
  beforeEach(() => {
    _resetChatForTests();
  });

  it("passes inputRef through to the composer textarea, so a parent can focus it", () => {
    seed({ items: [] });
    const ref = createRef<HTMLTextAreaElement>();
    render(<ChatPanel inputRef={ref} />);

    expect(ref.current).toBe(screen.getByTestId("chat-input"));
    act(() => ref.current?.focus());
    expect(screen.getByTestId("chat-input")).toHaveFocus();
  });

  it("disables the composer while history loads and while chat is unavailable", () => {
    seed({ history: "loading" });
    const { unmount } = render(<ChatPanel />);
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "hi" } });
    expect((screen.getByTestId("chat-send") as HTMLButtonElement).disabled).toBe(true);
    unmount();

    seed({ history: "ready", unavailable: UNAVAILABLE_DETAIL });
    render(<ChatPanel />);
    expect(screen.getByTestId("chat-input")).toBeDisabled();
    expect(screen.getByTestId("chat-input")).toHaveAttribute(
      "placeholder",
      "Chat needs an OpenAI API key",
    );
    expect(screen.getByTestId("chat-send")).toBeDisabled();
  });
});
