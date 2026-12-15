import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ChatPanel from "@/components/ChatPanel";
import { ApiError } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";

const assistant: ChatMessage = {
  role: "assistant",
  content: "Adding PYPL to your watchlist and buying 10 shares of AAPL.",
  actions: {
    watchlist_changes: [{ ticker: "PYPL", action: "add", status: "executed", error: null }],
    trades: [
      { ticker: "AAPL", side: "buy", quantity: 10, price: null, status: "failed", error: "Insufficient cash" },
      { ticker: "MSFT", side: "buy", quantity: 1, price: 410.25, status: "executed", error: null },
    ],
  },
  created_at: "2026-12-11T15:30:00Z",
};

const makeClient = (history: ChatMessage[] = [], reply?: Promise<ChatMessage>) => ({
  getChat: vi.fn().mockResolvedValue({ messages: history }),
  sendChat: vi.fn().mockReturnValue(reply ?? Promise.resolve(assistant)),
});

describe("ChatPanel", () => {
  it("loads history and renders inline action results", async () => {
    const client = makeClient([
      { role: "user", content: "do it", actions: null, created_at: "2026-12-11T15:29:59Z" },
      assistant,
    ]);
    render(<ChatPanel open onClose={() => {}} client={client} />);
    const msgs = await screen.findAllByTestId("chat-message");
    expect(msgs.map((m) => m.dataset.role)).toEqual(["user", "assistant"]);
    const actions = screen.getAllByTestId("chat-action");
    expect(actions.map((a) => [a.dataset.kind, a.dataset.status, a.textContent])).toEqual([
      ["watchlist", "executed", "✓Added PYPL to watchlist"],
      ["trade", "failed", "✕Buy 10 AAPL failed: Insufficient cash"],
      ["trade", "executed", "✓Bought 1 MSFT at 410.25"],
    ]);
  });

  it("shows a loading indicator while waiting, then the reply, and reports actions", async () => {
    let resolve!: (m: ChatMessage) => void;
    const client = makeClient([], new Promise<ChatMessage>((r) => (resolve = r)));
    const onActions = vi.fn();
    const user = userEvent.setup();
    render(<ChatPanel open onClose={() => {}} client={client} onActions={onActions} />);
    await waitFor(() => expect(client.getChat).toHaveBeenCalled());

    await user.type(screen.getByTestId("chat-input"), "buy some{Enter}");
    expect(client.sendChat).toHaveBeenCalledWith("buy some");
    expect(screen.getByTestId("chat-loading")).toBeInTheDocument();
    expect(screen.getByTestId("chat-send")).toBeDisabled();
    expect(screen.getAllByTestId("chat-message")[0]).toHaveTextContent("buy some");

    resolve(assistant);
    await waitFor(() => expect(screen.queryByTestId("chat-loading")).not.toBeInTheDocument());
    expect(screen.getAllByTestId("chat-message")).toHaveLength(2);
    expect(onActions).toHaveBeenCalledWith(assistant.actions);
  });

  it("does not report actions for a plain reply", async () => {
    const plain: ChatMessage = { ...assistant, content: "This is a mock response.", actions: { trades: [], watchlist_changes: [] } };
    const client = makeClient([], Promise.resolve(plain));
    const onActions = vi.fn();
    const user = userEvent.setup();
    render(<ChatPanel open onClose={() => {}} client={client} onActions={onActions} />);
    await user.type(screen.getByTestId("chat-input"), "hello{Enter}");
    await screen.findByText("This is a mock response.");
    expect(onActions).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chat-actions")).not.toBeInTheDocument();
  });

  it("shows the error detail and restores the draft when the call fails", async () => {
    const client = makeClient();
    client.sendChat.mockRejectedValue(new ApiError(503, "Chat is unavailable: OPENAI_API_KEY is not set"));
    const user = userEvent.setup();
    render(<ChatPanel open onClose={() => {}} client={client} />);
    await user.type(screen.getByTestId("chat-input"), "hi{Enter}");
    expect(await screen.findByTestId("chat-error")).toHaveTextContent("OPENAI_API_KEY is not set");
    expect(screen.queryAllByTestId("chat-message")).toHaveLength(0);
    expect(screen.getByTestId("chat-input")).toHaveValue("hi");
  });
});
