// frontend/lib/chat/chatStore.test.ts
// Every send outcome the chat panel shows is decided by the store (03-UI-SPEC "Message list",
// "Send failures other than 503", "Unavailable notice", "Reset interaction"; RESEARCH
// Pitfalls 11 and 13).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetAccountForTests, accountStore } from "@/lib/account/accountStore";
import { NETWORK_ERROR } from "@/lib/api/client";
import type { ChatActions, ChatMessage } from "@/lib/api/types";
import {
  _resetChatLayoutForTests,
  openChatDrawer,
  setChatCollapsed,
} from "@/lib/chat/chatLayoutStore";
import { _resetHighlightsForTests, highlightStore } from "@/lib/ui/highlightStore";
import { _resetToastsForTests, toastStore } from "@/lib/ui/toastStore";
import { desktop, narrow, stubMatchMedia } from "@/testing/media";
import { type MockRoute, mockApi } from "@/testing/mockApi";

import {
  _resetChatForTests,
  CHAT_TIMEOUT_MS,
  chatStore,
  clearChat,
  loadChatHistory,
  retryChat,
  sendChat,
  STORED_TURN_WINDOW_MS,
  TIMEOUT_COPY,
} from "./chatStore";

const T = "2026-12-15T14:32:00Z";

const NO_ACTIONS: ChatActions = { watchlist_changes: [], trades: [] };

const EXECUTED: ChatActions = {
  watchlist_changes: [],
  trades: [
    { ticker: "AAPL", side: "buy", quantity: 1, price: 190, status: "executed", error: null },
  ],
};

const FAILED_ONLY: ChatActions = {
  watchlist_changes: [],
  trades: [
    {
      ticker: "AAPL",
      side: "sell",
      quantity: 1,
      price: null,
      status: "failed",
      error: "Insufficient shares",
    },
  ],
};

const user = (content: string, created_at = T): ChatMessage => ({
  role: "user",
  content,
  actions: null,
  created_at,
});

const assistant = (content: string, actions = NO_ACTIONS, created_at = T): ChatMessage => ({
  role: "assistant",
  content,
  actions,
  created_at,
});

const PORTFOLIO = { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] };

/** The three account reads behind loadAll(). */
const ACCOUNT_ROUTES: Record<string, MockRoute> = {
  "GET /api/portfolio": { status: 200, body: PORTFOLIO },
  "GET /api/watchlist": { status: 200, body: { tickers: [] } },
  "GET /api/portfolio/history": { status: 200, body: { snapshots: [] } },
};

type HeldPost = {
  body: unknown;
  signal: AbortSignal | undefined;
  /** Answer the request with a status and JSON body. */
  reply: (status: number, body: unknown) => void;
  /** Reject the fetch, as a dropped connection does. */
  drop: () => void;
};

/**
 * mockApi for every route except POST /api/chat, whose requests are held until the test answers
 * them. A held request rejects with the signal's reason when its signal aborts, as fetch does.
 */
function heldChat(routes: Record<string, MockRoute> = {}) {
  const api = mockApi(routes);
  const routed = globalThis.fetch;
  const posts: HeldPost[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if ((init?.method ?? "GET") !== "POST" || path !== "/api/chat") return routed(input, init);
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal ?? undefined;
      signal?.addEventListener("abort", () => reject(signal.reason));
      posts.push({
        body: JSON.parse(String(init?.body)),
        signal,
        reply: (status, body) =>
          resolve(
            new Response(JSON.stringify(body), {
              status,
              headers: { "Content-Type": "application/json" },
            }),
          ),
        drop: () => reject(new TypeError("Failed to fetch")),
      });
    });
  });
  return { api, posts };
}

const routes = (calls: { method: string; path: string }[]) =>
  calls.map((c) => `${c.method} ${c.path}`);

const state = () => chatStore.getState();

const summary = () =>
  state().items.map((it) => ({
    role: it.message.role,
    content: it.message.content,
    status: it.status,
  }));

describe("chat store", () => {
  beforeEach(() => {
    _resetChatForTests();
    _resetAccountForTests();
    _resetHighlightsForTests();
    _resetToastsForTests();
    _resetChatLayoutForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe("sendChat guards", () => {
    it("sends one POST and one pending message for two sends in the same tick", async () => {
      const { posts } = heldChat();
      const first = sendChat("buy 1 AAPL");
      const second = sendChat("buy 1 AAPL");
      expect(posts).toHaveLength(1);
      expect(summary()).toEqual([{ role: "user", content: "buy 1 AAPL", status: "pending" }]);
      expect(state().pending).toBe(true);
      posts[0].reply(200, assistant("Buying 1 share of AAPL."));
      await Promise.all([first, second]);
      expect(posts).toHaveLength(1);
    });

    it("sends nothing for whitespace-only text", async () => {
      const { posts } = heldChat();
      await sendChat("   ");
      expect(posts).toHaveLength(0);
      expect(state().items).toEqual([]);
    });

    it("sends nothing while the history is loading", async () => {
      const { posts } = heldChat({ "GET /api/chat": { status: 200, body: { messages: [] } } });
      const loading = loadChatHistory();
      await sendChat("hello");
      expect(posts).toHaveLength(0);
      await loading;
    });

    it("sends the trimmed text", async () => {
      const { posts } = heldChat();
      const done = sendChat("  hello  ");
      expect(posts[0].body).toEqual({ message: "hello" });
      posts[0].reply(200, assistant("Hi."));
      await done;
    });
  });

  describe("a 200 reply", () => {
    it("marks the echo sent with the reply's created_at and appends the reply", async () => {
      const { posts } = heldChat();
      const done = sendChat("hello");
      posts[0].reply(200, assistant("This is a mock response.", NO_ACTIONS, "2026-12-15T14:40:00Z"));
      await done;
      expect(summary()).toEqual([
        { role: "user", content: "hello", status: "sent" },
        { role: "assistant", content: "This is a mock response.", status: "sent" },
      ]);
      expect(state().items[0].message.created_at).toBe("2026-12-15T14:40:00Z");
      expect(state().pending).toBe(false);
    });

    it("refetches the account when an action executed", async () => {
      const { api, posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("buy 1 AAPL");
      posts[0].reply(200, assistant("Buying 1 share of AAPL.", EXECUTED));
      await done;
      expect(routes(api.calls).sort()).toEqual([
        "GET /api/portfolio",
        "GET /api/portfolio/history",
        "GET /api/watchlist",
      ]);
    });

    it("refetches nothing when every action failed or there were none", async () => {
      const { api, posts } = heldChat(ACCOUNT_ROUTES);
      const first = sendChat("sell 1 AAPL");
      posts[0].reply(200, assistant("Selling 1 share of AAPL.", FAILED_ONLY));
      await first;
      const second = sendChat("hello");
      posts[1].reply(200, assistant("This is a mock response."));
      await second;
      expect(api.calls).toEqual([]);
    });

    it("captures the clock for timestamps when the reply lands", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.UTC(2026, 11, 15, 9, 0));
      const { posts } = heldChat();
      const done = sendChat("hello");
      expect(state().now).toBe(Date.UTC(2026, 11, 15, 9, 0));
      vi.setSystemTime(Date.UTC(2026, 11, 15, 9, 1));
      posts[0].reply(200, assistant("Hi."));
      await done;
      expect(state().now).toBe(Date.UTC(2026, 11, 15, 9, 1));
    });
  });

  describe("send failures other than 503", () => {
    it.each([
      [409, "Another message is still being processed. Try again in a moment."],
      [502, "The AI assistant couldn't respond. Nothing was executed. Try again."],
      [504, "The AI assistant took too long to respond. Nothing was executed. Try again."],
      [422, "Message must be at most 2000 characters"],
    ])("a %i fails the message, retryable, with the detail verbatim", async (status, detail) => {
      const { api, posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("hello");
      posts[0].reply(status, { detail });
      await done;
      const [echo] = state().items;
      expect(state().items).toHaveLength(1);
      expect(echo.status).toBe("failed");
      expect(echo.error).toBe(detail);
      expect(echo.retryable).toBe(true);
      expect(state().pending).toBe(false);
      expect(state().unavailable).toBeNull();
      expect(api.calls).toEqual([]);
    });
  });

  describe("a 503", () => {
    const DETAIL =
      "AI chat is unavailable: add OPENAI_API_KEY to .env and restart FinAlly. " +
      "Everything else works without it.";

    it("fails the message without retry and latches chat as unavailable", async () => {
      const { api, posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("hello");
      posts[0].reply(503, { detail: DETAIL });
      await done;
      const [echo] = state().items;
      expect(echo.status).toBe("failed");
      expect(echo.error).toBe(DETAIL);
      expect(echo.retryable).toBe(false);
      expect(state().unavailable).toBe(DETAIL);
      expect(state().pending).toBe(false);
      expect(api.calls).toEqual([]);
    });

    it("blocks every later send until reload", async () => {
      const { posts } = heldChat();
      const done = sendChat("hello");
      posts[0].reply(503, { detail: DETAIL });
      await done;
      await sendChat("hello again");
      expect(posts).toHaveLength(1);
      expect(state().items).toHaveLength(1);
    });
  });

  describe("network error or client timeout", () => {
    const HISTORY = [user("hi"), assistant("Hello.")];

    async function withHistory(extra: Record<string, MockRoute> = {}) {
      const routesTable: Record<string, MockRoute> = {
        ...ACCOUNT_ROUTES,
        "GET /api/chat": { status: 200, body: { messages: HISTORY } },
        ...extra,
      };
      const held = heldChat(routesTable);
      await loadChatHistory();
      held.api.calls.length = 0;
      return { ...held, routesTable };
    }

    it("re-reads the conversation and the account, and keeps a turn the server stored", async () => {
      const { api, posts, routesTable } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: {
          messages: [
            ...HISTORY,
            user("buy 1 AAPL"),
            assistant("Buying 1 share of AAPL.", EXECUTED),
          ],
        },
      };
      posts[0].drop();
      await done;
      expect(summary()).toEqual([
        { role: "user", content: "hi", status: "sent" },
        { role: "assistant", content: "Hello.", status: "sent" },
        { role: "user", content: "buy 1 AAPL", status: "sent" },
        { role: "assistant", content: "Buying 1 share of AAPL.", status: "sent" },
      ]);
      expect(state().items.every((it) => it.error === null)).toBe(true);
      expect(state().pending).toBe(false);
      expect(routes(api.calls).sort()).toEqual([
        "GET /api/chat",
        "GET /api/portfolio",
        "GET /api/portfolio/history",
        "GET /api/watchlist",
      ]);
    });

    it("fails with the network copy when the server did not store the turn", async () => {
      const { posts } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      posts[0].drop();
      await done;
      const echo = state().items.at(-1);
      expect(echo?.message.content).toBe("buy 1 AAPL");
      expect(echo?.status).toBe("failed");
      expect(echo?.error).toBe(NETWORK_ERROR);
      expect(echo?.retryable).toBe(true);
      expect(state().pending).toBe(false);
    });

    it("does not count a different text at the expected place as the stored turn", async () => {
      const { posts, routesTable } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: { messages: [...HISTORY, user("sell 1 AAPL"), assistant("Selling.")] },
      };
      posts[0].drop();
      await done;
      expect(state().items.at(-1)?.status).toBe("failed");
    });

    it("fails with the network copy when the re-read itself fails", async () => {
      const { posts, routesTable } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = { status: 500, body: { detail: "boom" } };
      posts[0].drop();
      await done;
      expect(state().items.at(-1)?.error).toBe(NETWORK_ERROR);
    });

    it("aborts the request after 45 s and fails with the timeout copy", async () => {
      const controller = new AbortController();
      const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
      const { posts } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      expect(timeout).toHaveBeenCalledWith(CHAT_TIMEOUT_MS);
      expect(CHAT_TIMEOUT_MS).toBe(45_000);
      expect(posts[0].signal).toBe(controller.signal);
      controller.abort(new DOMException("signal timed out", "TimeoutError"));
      await done;
      const echo = state().items.at(-1);
      expect(echo?.status).toBe("failed");
      expect(echo?.error).toBe(TIMEOUT_COPY);
      expect(TIMEOUT_COPY).toBe("No reply arrived. Check the conversation above before you retry.");
      expect(echo?.retryable).toBe(true);
    });

    it("keeps a turn the server stored even after a timeout", async () => {
      const controller = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
      const { posts, routesTable } = await withHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: { messages: [...HISTORY, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
      };
      expect(posts).toHaveLength(1);
      controller.abort(new DOMException("signal timed out", "TimeoutError"));
      await done;
      expect(state().items.map((it) => it.status)).toEqual(["sent", "sent", "sent", "sent"]);
    });

    it("keeps Send blocked until the re-read settles", async () => {
      const { posts, routesTable } = await withHistory();
      const attempts: Promise<void>[] = [];
      routesTable["GET /api/chat"] = () => {
        attempts.push(sendChat("another")); // sent while the re-read is in flight
        return { status: 200, body: { messages: HISTORY } };
      };
      const done = sendChat("buy 1 AAPL");
      posts[0].drop();
      await done;
      await Promise.all(attempts);
      expect(attempts).toHaveLength(1);
      expect(posts).toHaveLength(1);
    });
  });

  describe("network error or client timeout after a failed history load (CR-01)", () => {
    const OLD_T = "2026-12-15T14:00:00Z";
    const OLD = [user("hi", OLD_T), assistant("Hello.", NO_ACTIONS, OLD_T)];

    /** The history load answered 500, so the store holds no server rows (history "error"). */
    async function withFailedHistory(extra: Record<string, MockRoute> = {}) {
      const routesTable: Record<string, MockRoute> = {
        ...ACCOUNT_ROUTES,
        "GET /api/chat": { status: 500, body: { detail: "boom" } },
        ...extra,
      };
      const held = heldChat(routesTable);
      await loadChatHistory();
      expect(state().history).toBe("error");
      held.api.calls.length = 0;
      return { ...held, routesTable };
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.parse(T));
    });

    it("keeps a turn the server stored after a network error, with one POST", async () => {
      const { posts, routesTable } = await withFailedHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: {
          messages: [...OLD, user("buy 1 AAPL"), assistant("Buying 1 share of AAPL.", EXECUTED)],
        },
      };
      posts[0].drop();
      await done;
      expect(summary()).toEqual([
        { role: "user", content: "hi", status: "sent" },
        { role: "assistant", content: "Hello.", status: "sent" },
        { role: "user", content: "buy 1 AAPL", status: "sent" },
        { role: "assistant", content: "Buying 1 share of AAPL.", status: "sent" },
      ]);
      expect(state().items.every((it) => it.error === null)).toBe(true);
      expect(state().history).toBe("ready");
      expect(state().pending).toBe(false);
      expect(highlightStore.getState().entries.AAPL?.source).toBe("ai");
      expect(posts).toHaveLength(1);
    });

    it("keeps a turn the server stored after the 45 s timeout", async () => {
      const controller = new AbortController();
      vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
      const { posts, routesTable } = await withFailedHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: { messages: [...OLD, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
      };
      controller.abort(new DOMException("signal timed out", "TimeoutError"));
      await done;
      expect(state().items.map((it) => it.status)).toEqual(["sent", "sent", "sent", "sent"]);
      expect(state().items.some((it) => it.status === "failed")).toBe(false);
      expect(posts).toHaveLength(1);
    });

    it("keeps a stored turn on a later send while the history stays in error", async () => {
      const { posts, routesTable } = await withFailedHistory();
      const first = sendChat("hello");
      posts[0].reply(200, assistant("Hi.", NO_ACTIONS, T));
      await first;
      const later = "2026-12-15T14:32:05Z";
      vi.setSystemTime(Date.parse(later));
      const second = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: {
          messages: [
            ...OLD,
            user("hello"),
            assistant("Hi."),
            user("buy 1 AAPL", later),
            assistant("Buying.", EXECUTED, later),
          ],
        },
      };
      posts[1].drop();
      await second;
      expect(state().items.some((it) => it.status === "failed")).toBe(false);
      expect(summary().at(-1)).toEqual({ role: "assistant", content: "Buying.", status: "sent" });
      expect(posts).toHaveLength(2);
    });

    it("fails with the network copy when the re-read holds only other turns", async () => {
      const { posts, routesTable } = await withFailedHistory();
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = { status: 200, body: { messages: OLD } };
      posts[0].drop();
      await done;
      const echo = state().items.at(-1);
      expect(echo?.message.content).toBe("buy 1 AAPL");
      expect(echo?.status).toBe("failed");
      expect(echo?.error).toBe(NETWORK_ERROR);
      expect(echo?.retryable).toBe(true);
    });

    describe("stored-turn match rules (CHATUI-04 edges)", () => {
      const sentAt = Date.parse(T);
      const LATER = "2026-12-15T14:32:05Z";
      const MSFT_EXECUTED: ChatActions = {
        watchlist_changes: [],
        trades: [
          { ticker: "MSFT", side: "buy", quantity: 1, price: 410, status: "executed", error: null },
        ],
      };

      /** The store with its history never loaded, loaded with OLD, or failed to load. */
      async function atHistory(kind: "idle" | "ready" | "error") {
        if (kind === "error") return withFailedHistory();
        const routesTable: Record<string, MockRoute> = {
          ...ACCOUNT_ROUTES,
          "GET /api/chat": { status: 200, body: { messages: OLD } },
        };
        const held = heldChat(routesTable);
        if (kind === "ready") await loadChatHistory();
        expect(state().history).toBe(kind);
        held.api.calls.length = 0;
        return { ...held, routesTable };
      }

      const failedItems = () =>
        state().items.filter((it) => it.status === "failed" || it.retryable);

      function expectFailedWithRetry(content: string) {
        const echo = state().items.at(-1);
        expect(echo?.message.content).toBe(content);
        expect(echo?.status).toBe("failed");
        expect(echo?.error).toBe(NETWORK_ERROR);
        expect(echo?.retryable).toBe(true);
      }

      /** First "buy 1 AAPL" answered 200 at T, then a second identical send at LATER, still held. */
      async function sendTwice() {
        const held = await withFailedHistory();
        const first = sendChat("buy 1 AAPL");
        held.posts[0].reply(200, assistant("Buying.", EXECUTED, T));
        await first;
        vi.setSystemTime(Date.parse(LATER));
        const second = sendChat("buy 1 AAPL");
        return { ...held, second };
      }

      it.each(["idle", "ready", "error"] as const)(
        "with the history %s at send time, a stored turn is never offered for a second send",
        async (kind) => {
          const { posts, routesTable } = await atHistory(kind);
          const done = sendChat("buy 1 AAPL");
          const echoId = state().items.at(-1)?.id ?? -1;
          routesTable["GET /api/chat"] = {
            status: 200,
            body: { messages: [...OLD, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
          };
          posts[0].drop();
          await done;
          expect(failedItems()).toEqual([]);
          expect(state().items.some((it) => it.id === echoId)).toBe(false);
          await retryChat(echoId);
          expect(posts).toHaveLength(1);
        },
      );

      it("counts a turn the server stripped of a trailing NEL as stored", async () => {
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL\u0085");
        expect(posts[0].body).toEqual({ message: "buy 1 AAPL\u0085" });
        routesTable["GET /api/chat"] = {
          status: 200,
          body: { messages: [...OLD, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
        };
        posts[0].drop();
        await done;
        expect(failedItems()).toEqual([]);
        expect(summary().at(-2)).toEqual({ role: "user", content: "buy 1 AAPL", status: "sent" });
      });

      it("does not count an earlier identical turn the page held as the new one", async () => {
        const { posts, routesTable, second } = await sendTwice();
        routesTable["GET /api/chat"] = {
          status: 200,
          body: { messages: [...OLD, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
        };
        posts[1].drop();
        await second;
        expectFailedWithRetry("buy 1 AAPL");
        expect(state().items.filter((it) => it.status === "failed")).toHaveLength(1);
      });

      it("counts the second identical turn when the server stored both", async () => {
        const { posts, routesTable, second } = await sendTwice();
        routesTable["GET /api/chat"] = {
          status: 200,
          body: {
            messages: [
              ...OLD,
              user("buy 1 AAPL"),
              assistant("Buying.", EXECUTED),
              user("buy 1 AAPL", LATER),
              assistant("Buying again.", EXECUTED, LATER),
            ],
          },
        };
        posts[1].drop();
        await second;
        expect(failedItems()).toEqual([]);
        expect(summary().at(-1)).toEqual({
          role: "assistant",
          content: "Buying again.",
          status: "sent",
        });
        expect(posts).toHaveLength(2);
      });

      it.each([
        ["exactly the window before the send counts as stored", 0, false],
        ["one second earlier does not count", 1_000, true],
      ])("a same-text turn stored %s", async (_label, extra, fails) => {
        const at = new Date(sentAt - STORED_TURN_WINDOW_MS - extra)
          .toISOString()
          .replace(".000Z", "Z");
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL");
        routesTable["GET /api/chat"] = {
          status: 200,
          body: { messages: [...OLD, user("buy 1 AAPL", at), assistant("Buying.", EXECUTED, at)] },
        };
        posts[0].drop();
        await done;
        if (fails) expectFailedWithRetry("buy 1 AAPL");
        else expect(failedItems()).toEqual([]);
      });

      it("fails with Retry when the re-read returns no rows at all", async () => {
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL");
        routesTable["GET /api/chat"] = { status: 200, body: { messages: [] } };
        posts[0].drop();
        await done;
        expectFailedWithRetry("buy 1 AAPL");
      });

      it("glows our own stored turn, not another tab's later one", async () => {
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL");
        routesTable["GET /api/chat"] = {
          status: 200,
          body: {
            messages: [
              ...OLD,
              user("buy 1 AAPL"),
              assistant("Buying.", EXECUTED),
              user("buy 1 MSFT"),
              assistant("Buying MSFT.", MSFT_EXECUTED),
            ],
          },
        };
        posts[0].drop();
        await done;
        expect(failedItems()).toEqual([]);
        expect(highlightStore.getState().entries.AAPL?.source).toBe("ai");
        expect(highlightStore.getState().entries.MSFT).toBeUndefined();
      });

      it("takes the last unaccounted same-text turn when there are several", async () => {
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL");
        routesTable["GET /api/chat"] = {
          status: 200,
          body: {
            messages: [
              ...OLD,
              user("buy 1 AAPL"),
              assistant("Another tab.", MSFT_EXECUTED),
              user("buy 1 AAPL"),
              assistant("Buying.", EXECUTED),
            ],
          },
        };
        posts[0].drop();
        await done;
        expect(failedItems()).toEqual([]);
        expect(highlightStore.getState().entries.AAPL?.source).toBe("ai");
        expect(highlightStore.getState().entries.MSFT).toBeUndefined();
      });

      it("uses the rows held at send time, not a history reload that lands mid-flight", async () => {
        const { posts, routesTable } = await withFailedHistory();
        const done = sendChat("buy 1 AAPL");
        routesTable["GET /api/chat"] = {
          status: 200,
          body: { messages: [...OLD, user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
        };
        await loadChatHistory();
        expect(state().history).toBe("ready");
        expect(summary()).toContainEqual({ role: "user", content: "buy 1 AAPL", status: "sent" });
        posts[0].drop();
        await done;
        expect(failedItems()).toEqual([]);
        expect(summary()).toEqual([
          { role: "user", content: "hi", status: "sent" },
          { role: "assistant", content: "Hello.", status: "sent" },
          { role: "user", content: "buy 1 AAPL", status: "sent" },
          { role: "assistant", content: "Buying.", status: "sent" },
        ]);
        expect(posts).toHaveLength(1);
      });
    });
  });

  describe("retryChat", () => {
    async function failedSend(text: string, posts: HeldPost[], status = 502) {
      const done = sendChat(text);
      posts.at(-1)?.reply(status, { detail: "The AI assistant couldn't respond." });
      await done;
      const failed = state().items.find((it) => it.status === "failed" && it.message.content === text);
      if (!failed) throw new Error("expected a failed item");
      return failed;
    }

    it("removes the failed message and sends the same text once at the bottom", async () => {
      const { posts } = heldChat();
      const failed = await failedSend("buy 1 AAPL", posts);
      const ok = sendChat("hello");
      posts[1].reply(200, assistant("Hi."));
      await ok;

      const retried = retryChat(failed.id);
      expect(posts).toHaveLength(3);
      expect(posts[2].body).toEqual({ message: "buy 1 AAPL" });
      expect(summary()).toEqual([
        { role: "user", content: "hello", status: "sent" },
        { role: "assistant", content: "Hi.", status: "sent" },
        { role: "user", content: "buy 1 AAPL", status: "pending" },
      ]);
      expect(state().items.some((it) => it.id === failed.id)).toBe(false);
      posts[2].reply(200, assistant("Buying 1 share of AAPL."));
      await retried;
      expect(summary().at(-1)).toEqual({
        role: "assistant",
        content: "Buying 1 share of AAPL.",
        status: "sent",
      });
    });

    it("does nothing while another request is pending", async () => {
      const { posts } = heldChat();
      const failed = await failedSend("buy 1 AAPL", posts);
      const pending = sendChat("hello");
      const before = state().items;
      await retryChat(failed.id);
      expect(posts).toHaveLength(2);
      expect(state().items).toBe(before);
      posts[1].reply(200, assistant("Hi."));
      await pending;
    });

    it("does nothing for a message that cannot be retried", async () => {
      const { posts } = heldChat();
      const failed = await failedSend("hello", posts, 503);
      const before = state().items;
      await retryChat(failed.id);
      expect(posts).toHaveLength(1);
      expect(state().items).toBe(before);
    });

    it("does nothing for a sent message or an unknown id", async () => {
      const { posts } = heldChat();
      const done = sendChat("hello");
      posts[0].reply(200, assistant("Hi."));
      await done;
      const before = state().items;
      await retryChat(before[0].id);
      await retryChat(9999);
      expect(posts).toHaveLength(1);
      expect(state().items).toBe(before);
    });

    it("sends once for two retries in the same tick", async () => {
      const { posts } = heldChat();
      const failed = await failedSend("buy 1 AAPL", posts);
      const a = retryChat(failed.id);
      const b = retryChat(failed.id);
      expect(posts).toHaveLength(2);
      posts[1].reply(200, assistant("Buying."));
      await Promise.all([a, b]);
      expect(state().items.filter((it) => it.message.role === "user")).toHaveLength(1);
    });
  });

  describe("clearChat", () => {
    it("empties the conversation and bumps the generation", () => {
      chatStore.setState({ history: "error" });
      const { generation } = state();
      clearChat();
      expect(state().items).toEqual([]);
      expect(state().pending).toBe(false);
      expect(state().history).toBe("ready");
      expect(state().generation).toBe(generation + 1);
    });

    it("drops a reply that lands after the clear, and refetches nothing for it", async () => {
      const { api, posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("buy 1 AAPL");
      clearChat();
      expect(state().items).toEqual([]);
      expect(state().pending).toBe(false);
      posts[0].reply(200, assistant("Buying 1 share of AAPL.", EXECUTED));
      await done;
      expect(state().items).toEqual([]);
      expect(state().pending).toBe(false);
      expect(api.calls).toEqual([]);
    });

    it("drops a failure that lands after the clear", async () => {
      const { posts } = heldChat();
      const done = sendChat("hello");
      clearChat();
      posts[0].reply(503, { detail: "unavailable" });
      await done;
      expect(state().items).toEqual([]);
      expect(state().unavailable).toBeNull();
    });

    it("does not let a stale send release a newer send's pending flag", async () => {
      const { posts } = heldChat();
      const old = sendChat("first");
      clearChat();
      const fresh = sendChat("second");
      posts[0].reply(200, assistant("Late."));
      await old;
      expect(state().pending).toBe(true);
      expect(summary()).toEqual([{ role: "user", content: "second", status: "pending" }]);
      posts[1].reply(200, assistant("On time."));
      await fresh;
      expect(state().pending).toBe(false);
    });

    it("drops a history load that started before the clear", async () => {
      heldChat({ "GET /api/chat": { status: 200, body: { messages: [user("hi"), assistant("Hello.")] } } });
      const loading = loadChatHistory();
      clearChat();
      await loading;
      expect(state().items).toEqual([]);
      expect(state().history).toBe("ready");
    });

    it("keeps the unavailable latch, since a reset adds no key", async () => {
      const { posts } = heldChat();
      const done = sendChat("hello");
      posts[0].reply(503, { detail: "unavailable" });
      await done;
      clearChat();
      expect(state().unavailable).toBe("unavailable");
      expect(state().items).toEqual([]);
    });
  });

  describe("after a reply: the glow (CHATUI-05)", () => {
    const MIXED: ChatActions = {
      watchlist_changes: [{ ticker: "PYPL", action: "add", status: "executed", error: null }],
      trades: [
        { ticker: "AAPL", side: "buy", quantity: 1, price: 190, status: "executed", error: null },
        { ticker: "PYPL", side: "buy", quantity: 2, price: 60, status: "executed", error: null },
        {
          ticker: "MSFT",
          side: "sell",
          quantity: 1,
          price: null,
          status: "failed",
          error: "Insufficient shares",
        },
      ],
    };

    /** Every highlight store update, with whether the portfolio refetch had landed by then. */
    function recordGlows() {
      const glows: { tickers: string[]; sources: string[]; portfolioReady: boolean }[] = [];
      const stop = highlightStore.subscribe((s) => {
        const entries = Object.entries(s.entries);
        if (entries.length === 0) return;
        glows.push({
          tickers: entries.map(([ticker]) => ticker),
          sources: entries.map(([, entry]) => entry.source),
          portfolioReady: accountStore.getState().portfolio.status === "ready",
        });
      });
      return { glows, stop };
    }

    it("glows the de-duplicated executed tickers once, as ai, after the refetch", async () => {
      const { glows, stop } = recordGlows();
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("add PYPL, buy AAPL and PYPL, sell MSFT");
      posts[0].reply(200, assistant("Submitting.", MIXED));
      await done;
      stop();
      expect(glows.length).toBe(1);
      expect(glows[0].tickers.sort()).toEqual(["AAPL", "PYPL"]);
      expect(glows[0].sources).toEqual(["ai", "ai"]);
      expect(glows[0].portfolioReady).toBe(true);
    });

    it("glows nothing when every action failed or there were none", async () => {
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const first = sendChat("sell 1 AAPL");
      posts[0].reply(200, assistant("Selling 1 share of AAPL.", FAILED_ONLY));
      await first;
      const second = sendChat("hello");
      posts[1].reply(200, assistant("This is a mock response."));
      await second;
      expect(highlightStore.getState().entries).toEqual({});
    });

    it("glows nothing for a failed request", async () => {
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("buy 1 AAPL");
      posts[0].reply(502, { detail: "The AI assistant couldn't respond." });
      await done;
      expect(highlightStore.getState().entries).toEqual({});
    });

    it("glows a reconciled turn the server stored with an executed action", async () => {
      const routesTable: Record<string, MockRoute> = {
        ...ACCOUNT_ROUTES,
        "GET /api/chat": { status: 200, body: { messages: [] } },
      };
      const { api, posts } = heldChat(routesTable);
      await loadChatHistory();
      api.calls.length = 0;
      const done = sendChat("buy 1 AAPL");
      routesTable["GET /api/chat"] = {
        status: 200,
        body: { messages: [user("buy 1 AAPL"), assistant("Buying.", EXECUTED)] },
      };
      posts[0].drop();
      await done;
      expect(Object.keys(highlightStore.getState().entries).join(",")).toBe("AAPL");
      expect(highlightStore.getState().entries.AAPL.source).toBe("ai");
      // The reconcile's own refetch is the only one.
      expect(api.calls.filter((c) => c.path === "/api/portfolio")).toHaveLength(1);
    });

    it("skips the glow when a reset lands during the post-reply refetch", async () => {
      const { posts } = heldChat({
        ...ACCOUNT_ROUTES,
        "GET /api/portfolio": () => {
          clearChat();
          return { status: 200, body: PORTFOLIO };
        },
      });
      const done = sendChat("buy 1 AAPL");
      posts[0].reply(200, assistant("Buying 1 share of AAPL.", EXECUTED));
      await done;
      expect(Object.keys(highlightStore.getState().entries).length).toBe(0);
    });
  });

  describe("after a reply: the hidden-panel toast (CHATUI-04)", () => {
    const TWO_EXECUTED: ChatActions = {
      watchlist_changes: [{ ticker: "PYPL", action: "add", status: "executed", error: null }],
      trades: [
        { ticker: "AAPL", side: "buy", quantity: 1, price: 190, status: "executed", error: null },
      ],
    };
    const ONE_OF_EACH: ChatActions = {
      watchlist_changes: [],
      trades: [
        { ticker: "AAPL", side: "buy", quantity: 1, price: 190, status: "executed", error: null },
        {
          ticker: "MSFT",
          side: "sell",
          quantity: 1,
          price: null,
          status: "failed",
          error: "Insufficient shares",
        },
      ],
    };

    const toasts = () =>
      toastStore.getState().toasts.map(({ kind, text, detail }) => ({ kind, text, detail }));

    /** Desktop with the panel collapsed to the rail. */
    function hideOnDesktop() {
      stubMatchMedia(desktop);
      setChatCollapsed(true);
    }

    async function reply(actions: ChatActions) {
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("do it");
      posts[0].reply(200, assistant("Submitting.", actions));
      await done;
    }

    it("toasts 'FinAlly replied' with '2 executed' when the rail is collapsed", async () => {
      hideOnDesktop();
      await reply(TWO_EXECUTED);
      expect(toasts().length).toBe(1);
      expect(toasts()).toEqual([
        { kind: "success", text: "FinAlly replied", detail: "2 executed" },
      ]);
    });

    it("toasts an error with '1 executed · 1 failed' when the drawer is closed", async () => {
      stubMatchMedia(narrow);
      await reply(ONE_OF_EACH);
      expect(toasts()).toEqual([
        { kind: "error", text: "FinAlly replied", detail: "1 executed · 1 failed" },
      ]);
    });

    it("toasts success with no detail for a reply without actions", async () => {
      hideOnDesktop();
      await reply(NO_ACTIONS);
      expect(toasts()).toEqual([{ kind: "success", text: "FinAlly replied", detail: undefined }]);
    });

    it("toasts 'FinAlly couldn't reply' with the error copy for a failed request", async () => {
      hideOnDesktop();
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("hello");
      posts[0].reply(502, { detail: "The AI assistant couldn't respond. Nothing was executed." });
      await done;
      expect(toasts()).toEqual([
        {
          kind: "error",
          text: "FinAlly couldn't reply",
          detail: "The AI assistant couldn't respond. Nothing was executed.",
        },
      ]);
    });

    it("toasts the network copy when an unstored turn fails while hidden", async () => {
      stubMatchMedia(narrow);
      const { posts } = heldChat({
        ...ACCOUNT_ROUTES,
        "GET /api/chat": { status: 200, body: { messages: [] } },
      });
      const done = sendChat("hello");
      posts[0].drop();
      await done;
      expect(toasts()).toEqual([
        { kind: "error", text: "FinAlly couldn't reply", detail: NETWORK_ERROR },
      ]);
    });

    it("toasts nothing while the docked panel is expanded", async () => {
      stubMatchMedia(desktop);
      await reply(TWO_EXECUTED);
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const failed = sendChat("hello");
      posts[0].reply(502, { detail: "The AI assistant couldn't respond." });
      await failed;
      expect(toasts().length).toBe(0);
    });

    it("toasts nothing while the drawer is open", async () => {
      stubMatchMedia(narrow);
      openChatDrawer();
      await reply(ONE_OF_EACH);
      expect(toasts().length).toBe(0);
    });

    it("toasts nothing for a reply dropped by a reset", async () => {
      hideOnDesktop();
      const { posts } = heldChat(ACCOUNT_ROUTES);
      const done = sendChat("buy 1 AAPL");
      clearChat();
      posts[0].reply(200, assistant("Buying.", EXECUTED));
      await done;
      expect(toasts().length).toBe(0);
    });
  });

  describe("loadChatHistory", () => {
    it("keeps local pending and failed messages after the loaded history", async () => {
      const { posts } = heldChat({
        "GET /api/chat": { status: 200, body: { messages: [user("hi"), assistant("Hello.")] } },
      });
      const failed = sendChat("first");
      posts[0].reply(502, { detail: "The AI assistant couldn't respond." });
      await failed;
      const pending = sendChat("second");

      await loadChatHistory();
      expect(summary()).toEqual([
        { role: "user", content: "hi", status: "sent" },
        { role: "assistant", content: "Hello.", status: "sent" },
        { role: "user", content: "first", status: "failed" },
        { role: "user", content: "second", status: "pending" },
      ]);
      expect(state().history).toBe("ready");
      posts[1].reply(200, assistant("Hi."));
      await pending;
    });

    it("sets the error state without throwing, and sending still works", async () => {
      const { posts } = heldChat({ "GET /api/chat": { status: 500, body: { detail: "boom" } } });
      await expect(loadChatHistory()).resolves.toBeUndefined();
      expect(state().history).toBe("error");
      const done = sendChat("hello");
      expect(posts).toHaveLength(1);
      posts[0].reply(200, assistant("Hi."));
      await done;
      expect(summary()).toHaveLength(2);
    });

    it("captures the clock when the history lands", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.UTC(2026, 11, 15, 10, 0));
      heldChat({ "GET /api/chat": { status: 200, body: { messages: [] } } });
      await loadChatHistory();
      expect(state().now).toBe(Date.UTC(2026, 11, 15, 10, 0));
    });
  });
});
