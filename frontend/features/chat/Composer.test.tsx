// frontend/features/chat/Composer.test.tsx
// The composer (03-UI-SPEC "Composer", CHATUI-02): Enter sends and Shift+Enter breaks the line,
// IME composition and a pending request block Enter, a double submit posts once (T-03-33), Send
// is disabled for blank text, while pending, loading or unavailable, the textarea auto-grows
// from 40 to 120 px, and the counter appears from 1,800 characters.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { ChatMessage } from "@/lib/api/types";
import { _resetChatForTests, type ChatState, chatStore } from "@/lib/chat/chatStore";
import { mockApi } from "@/testing/mockApi";

import { Composer } from "./Composer";

const REPLY: ChatMessage = {
  role: "assistant",
  content: "This is a mock response.",
  actions: { watchlist_changes: [], trades: [] },
  created_at: "2026-12-15T14:33:00Z",
};

function seed(state: Partial<ChatState> = {}) {
  chatStore.setState({ history: "ready", ...state });
}

function server() {
  return mockApi({
    "GET /api/chat": { status: 200, body: { messages: [] } },
    "POST /api/chat": { status: 200, body: REPLY },
  });
}

const posts = (api: ReturnType<typeof server>) =>
  api.calls.filter((c) => c.method === "POST" && c.path === "/api/chat");

const input = () => screen.getByTestId("chat-input") as HTMLTextAreaElement;
const send = () => screen.getByTestId("chat-send");

describe("Composer", () => {
  beforeEach(() => {
    _resetChatForTests();
  });

  it("sends on Enter once, clears the text and keeps focus in the textarea", async () => {
    const api = server();
    const user = userEvent.setup();
    seed();
    render(<Composer />);

    await user.type(input(), "buy 1 AAPL{Enter}");
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0].body).toEqual({ message: "buy 1 AAPL" });
    expect(input()).toHaveValue("");
    expect(input()).toHaveFocus();
  });

  it("inserts a newline on Shift+Enter and sends nothing", async () => {
    const api = server();
    const user = userEvent.setup();
    seed();
    render(<Composer />);

    await user.type(input(), "line 1{Shift>}{Enter}{/Shift}line 2");
    expect(input()).toHaveValue("line 1\nline 2");
    expect(posts(api)).toHaveLength(0);
  });

  it("ignores Enter during IME composition and keeps the text", () => {
    const api = server();
    seed();
    render(<Composer />);

    fireEvent.change(input(), { target: { value: "にほん" } });
    fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
    expect(input()).toHaveValue("にほん");
    expect(posts(api)).toHaveLength(0);
  });

  it("ignores Enter while a request is pending and keeps the draft", () => {
    const api = server();
    seed({ pending: true });
    render(<Composer />);

    fireEvent.change(input(), { target: { value: "next message" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(input()).toHaveValue("next message");
    expect(posts(api)).toHaveLength(0);
    // The textarea stays editable while pending.
    expect(input()).toBeEnabled();
  });

  it("sends exactly one POST for Enter followed by a click on Send in the same tick", async () => {
    const api = server();
    seed();
    render(<Composer />);

    fireEvent.change(input(), { target: { value: "buy 1 AAPL" } });
    act(() => {
      fireEvent.keyDown(input(), { key: "Enter" });
      fireEvent.click(send());
      fireEvent.click(send());
    });
    await waitFor(() => expect(chatStore.getState().pending).toBe(false));
    expect(posts(api)).toHaveLength(1);
  });

  it("disables Send for empty and whitespace-only text, and Enter does nothing", () => {
    const api = server();
    seed();
    render(<Composer />);

    expect(send()).toBeDisabled();
    fireEvent.change(input(), { target: { value: "   \n  " } });
    expect(send()).toBeDisabled();
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(posts(api)).toHaveLength(0);
    fireEvent.change(input(), { target: { value: "hi" } });
    expect(send()).toBeEnabled();
  });

  it.each([
    ["while pending", { pending: true }],
    ["while history loads", { history: "loading" as const }],
  ])("disables Send %s, with no spinner and a fixed width", (_, state) => {
    seed(state);
    render(<Composer />);
    fireEvent.change(input(), { target: { value: "hello" } });

    const button = send();
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName("Send message");
    expect(button).toHaveTextContent("Send");
    expect(button).toHaveClass("w-24");
    expect(button).not.toHaveAttribute("aria-busy");
    expect(button.querySelector(".animate-spin")).toBeNull();
    expect(button.querySelector("svg.lucide-send-horizontal")).not.toBeNull();
  });

  it("has the textarea attributes and placeholder", () => {
    seed();
    render(<Composer />);

    expect(input()).toHaveAttribute("maxLength", "2000");
    expect(input()).toHaveAccessibleName("Message FinAlly");
    expect(input()).toHaveAttribute("placeholder", "Ask FinAlly or tell it to trade…");
    expect(input()).toHaveAttribute("rows", "1");
    expect(input()).toHaveAttribute("enterKeyHint", "send");
    expect(input()).toBeEnabled();
  });

  it("disables the textarea and Send with the unavailable placeholder while chat is unavailable", () => {
    seed({ unavailable: "AI chat is unavailable" });
    render(<Composer />);

    expect(input()).toBeDisabled();
    expect(input()).toHaveAttribute("placeholder", "Chat needs an OpenAI API key");
    expect(send()).toBeDisabled();
  });

  it("always shows the hint and shows the counter from 1,800 characters", () => {
    seed();
    render(<Composer />);
    expect(screen.getByText("Enter to send · Shift+Enter for a new line")).toBeInTheDocument();

    fireEvent.change(input(), { target: { value: "a".repeat(1799) } });
    expect(screen.queryByText(/\/ 2,000$/)).toBeNull();

    fireEvent.change(input(), { target: { value: "a".repeat(1800) } });
    const counter = screen.getByText("1,800 / 2,000");
    expect(counter).toHaveClass("tabular-nums");
    expect(counter).not.toHaveClass("text-down");

    fireEvent.change(input(), { target: { value: "a".repeat(1850) } });
    expect(screen.getByText("1,850 / 2,000")).not.toHaveClass("text-down");

    fireEvent.change(input(), { target: { value: "a".repeat(2000) } });
    expect(screen.getByText("2,000 / 2,000")).toHaveClass("text-down");
  });

  it("sets the textarea height from its scroll height, clamped to 40 to 120 px", () => {
    let height = 20;
    const proto = HTMLTextAreaElement.prototype;
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => height });
    try {
      seed();
      render(<Composer />);
      fireEvent.change(input(), { target: { value: "a" } });
      expect(input().style.height).toBe("40px");

      height = 80;
      fireEvent.change(input(), { target: { value: "a\nb\nc" } });
      expect(input().style.height).toBe("80px");

      height = 300;
      fireEvent.change(input(), { target: { value: "a\nb\nc\nd\ne\nf\ng" } });
      expect(input().style.height).toBe("120px");
    } finally {
      delete (proto as unknown as Record<string, unknown>).scrollHeight;
    }
  });
});
