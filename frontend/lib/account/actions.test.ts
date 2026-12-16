// frontend/lib/account/actions.test.ts
// Every mutation ends with a refetch of server state; nothing is applied locally (UI-08). A
// successful reset also clears the chat (03-UI-SPEC "Reset interaction").
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import type { Portfolio, TradeResult, WatchlistEntry } from "@/lib/api/types";
import { _resetChatForTests, type ChatItem, chatStore } from "@/lib/chat/chatStore";
import { marketStore } from "@/lib/market/marketStore";
import { _resetSelectionForTests, selectionStore, selectTicker } from "@/lib/ui/selectionStore";
import { mockApi } from "@/testing/mockApi";

import { _resetAccountForTests, accountStore } from "./accountStore";
import { addTicker, removeTicker, resetAccount, trade } from "./actions";

const PORTFOLIO: Portfolio = {
  cash_balance: 8100,
  total_value: 10000,
  unrealized_pnl: 0,
  positions: [
    {
      ticker: "AAPL",
      quantity: 10,
      avg_cost: 190,
      current_price: 190,
      market_value: 1900,
      unrealized_pnl: 0,
      unrealized_pnl_percent: 0,
    },
  ],
};

const FRESH: Portfolio = { cash_balance: 10000, total_value: 10000, unrealized_pnl: 0, positions: [] };

const FILL: TradeResult = {
  ticker: "AAPL",
  side: "buy",
  quantity: 10,
  price: 190,
  executed_at: "2026-12-15T12:00:00Z",
  cash_balance: 8100,
};

const PYPL: WatchlistEntry = {
  ticker: "PYPL",
  price: 60.5,
  previous_price: 60.4,
  reference_price: 60,
};

const HISTORY = { snapshots: [{ total_value: 10000, recorded_at: "2026-12-15T12:00:00Z" }] };

async function rejection(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the promise to reject");
}

const routes = (calls: { method: string; path: string }[]) =>
  calls.map((c) => `${c.method} ${c.path}`);

describe("account actions", () => {
  beforeEach(() => {
    _resetAccountForTests();
    marketStore.setState(marketStore.getInitialState(), true);
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("trade", () => {
    it("posts quantity as a JSON number, then refetches portfolio and history", async () => {
      const api = mockApi({
        "POST /api/portfolio/trade": { status: 200, body: FILL },
        "GET /api/portfolio": { status: 200, body: PORTFOLIO },
        "GET /api/portfolio/history": { status: 200, body: HISTORY },
      });
      const out = await trade({ ticker: "AAPL", side: "buy", quantity: 10 });
      expect(out).toEqual({ result: FILL, changedTickers: ["AAPL"] });
      expect(api.calls[0]).toEqual({
        method: "POST",
        path: "/api/portfolio/trade",
        body: { ticker: "AAPL", side: "buy", quantity: 10 },
      });
      expect(typeof (api.calls[0].body as { quantity: unknown }).quantity).toBe("number");
      expect(routes(api.calls.slice(1)).sort()).toEqual([
        "GET /api/portfolio",
        "GET /api/portfolio/history",
      ]);
      expect(accountStore.getState().portfolio.data).toEqual(PORTFOLIO);
      expect(accountStore.getState().history.data).toEqual(HISTORY.snapshots);
    });

    it("rejects with the server detail verbatim and refetches nothing", async () => {
      const api = mockApi({
        "POST /api/portfolio/trade": { status: 400, body: { detail: "Insufficient cash" } },
      });
      const err = await rejection(trade({ ticker: "AAPL", side: "buy", quantity: 1000 }));
      expect(err.status).toBe(400);
      expect(err.detail).toBe("Insufficient cash");
      expect(routes(api.calls)).toEqual(["POST /api/portfolio/trade"]);
    });

    it("resolves when the trade succeeds but its refetch fails", async () => {
      mockApi({
        "POST /api/portfolio/trade": { status: 200, body: FILL },
        "GET /api/portfolio": { status: 500, body: { detail: "boom" } },
        "GET /api/portfolio/history": { status: 200, body: HISTORY },
      });
      await expect(trade({ ticker: "AAPL", side: "buy", quantity: 10 })).resolves.toEqual({
        result: FILL,
        changedTickers: ["AAPL"],
      });
      expect(accountStore.getState().portfolio.error).toBe("boom");
    });

    it("never applies the fill locally: the screen changes only from the refetch", async () => {
      accountStore.setState({ portfolio: { data: FRESH, status: "ready", error: null } });
      mockApi({
        "POST /api/portfolio/trade": { status: 200, body: FILL },
        "GET /api/portfolio": { status: 500, body: { detail: "boom" } },
        "GET /api/portfolio/history": { status: 200, body: HISTORY },
      });
      await trade({ ticker: "AAPL", side: "buy", quantity: 10 });
      expect(accountStore.getState().portfolio.data).toEqual(FRESH);
    });
  });

  describe("addTicker", () => {
    it("normalizes, posts and refetches the watchlist", async () => {
      const api = mockApi({
        "POST /api/watchlist": { status: 200, body: PYPL },
        "GET /api/watchlist": { status: 200, body: { tickers: [PYPL] } },
      });
      const out = await addTicker(" pypl ");
      expect(out).toEqual({ result: PYPL, changedTickers: ["PYPL"] });
      expect(api.calls[0]).toEqual({
        method: "POST",
        path: "/api/watchlist",
        body: { ticker: "PYPL" },
      });
      expect(routes(api.calls.slice(1))).toEqual(["GET /api/watchlist"]);
      expect(accountStore.getState().watchlist.data).toEqual([PYPL]);
    });

    it("rejects a 422 with the server detail verbatim", async () => {
      mockApi({
        "POST /api/watchlist": { status: 422, body: { detail: "Invalid ticker: '1'" } },
      });
      const err = await rejection(addTicker("1"));
      expect(err.status).toBe(422);
      expect(err.detail).toBe("Invalid ticker: '1'");
    });
  });

  describe("removeTicker", () => {
    it("sends DELETE and refetches the watchlist", async () => {
      const api = mockApi({
        "DELETE /api/watchlist/PYPL": { status: 204 },
        "GET /api/watchlist": { status: 200, body: { tickers: [] } },
      });
      await expect(removeTicker("PYPL")).resolves.toEqual({
        result: null,
        changedTickers: ["PYPL"],
      });
      expect(routes(api.calls)).toEqual(["DELETE /api/watchlist/PYPL", "GET /api/watchlist"]);
    });

    it("treats a 404 as already removed and still refetches", async () => {
      const api = mockApi({
        "DELETE /api/watchlist/PYPL": { status: 404, body: { detail: "PYPL is not on the watchlist" } },
        "GET /api/watchlist": { status: 200, body: { tickers: [] } },
      });
      await expect(removeTicker("PYPL")).resolves.toEqual({
        result: null,
        changedTickers: ["PYPL"],
      });
      expect(routes(api.calls)).toEqual(["DELETE /api/watchlist/PYPL", "GET /api/watchlist"]);
    });

    it("rejects other errors", async () => {
      mockApi({
        "DELETE /api/watchlist/PYPL": { status: 500, body: { detail: "boom" } },
      });
      const err = await rejection(removeTicker("PYPL"));
      expect(err.detail).toBe("boom");
    });

    describe("selection hand-off", () => {
      const entry = (ticker: string): WatchlistEntry => ({
        ticker,
        price: 100,
        previous_price: 100,
        reference_price: 100,
      });
      const remaining = (removed: string) =>
        ["AAPL", "NVDA", "MSFT"].filter((t) => t !== removed).map(entry);

      beforeEach(() => {
        accountStore.setState({
          watchlist: { data: ["AAPL", "NVDA", "MSFT"].map(entry), status: "ready", error: null },
          portfolio: { data: FRESH, status: "ready", error: null },
        });
        _resetSelectionForTests();
        selectTicker("NVDA");
      });

      it("moves the selection to the row that took its place before the watchlist refetch", async () => {
        const seq = selectionStore.getState().selectSeq;
        let selectedAtRefetch: string | null | undefined;
        mockApi({
          "DELETE /api/watchlist/NVDA": { status: 204 },
          "GET /api/watchlist": () => {
            selectedAtRefetch = selectionStore.getState().selected;
            return { status: 200, body: { tickers: remaining("NVDA") } };
          },
        });
        await removeTicker("NVDA");
        expect(selectedAtRefetch).toBe("MSFT");
        expect(selectionStore.getState().selected).toBe("MSFT");
        expect(selectionStore.getState().selectSeq).toBe(seq);
      });

      it("keeps a selection the user changed while the DELETE was in flight", async () => {
        mockApi({
          "DELETE /api/watchlist/NVDA": () => {
            selectTicker("AAPL");
            return { status: 204 };
          },
          "GET /api/watchlist": { status: 200, body: { tickers: remaining("NVDA") } },
        });
        const seq = selectionStore.getState().selectSeq;
        await removeTicker("NVDA");
        expect(selectionStore.getState().selected).toBe("AAPL");
        expect(selectionStore.getState().selectSeq).toBe(seq + 1); // the user's click only
      });

      it("moves the selection the same way on a 404 and still refetches", async () => {
        const seq = selectionStore.getState().selectSeq;
        let selectedAtRefetch: string | null | undefined;
        const api = mockApi({
          "DELETE /api/watchlist/NVDA": {
            status: 404,
            body: { detail: "NVDA is not on the watchlist" },
          },
          "GET /api/watchlist": () => {
            selectedAtRefetch = selectionStore.getState().selected;
            return { status: 200, body: { tickers: remaining("NVDA") } };
          },
        });
        await removeTicker("NVDA");
        expect(selectedAtRefetch).toBe("MSFT");
        expect(selectionStore.getState().selected).toBe("MSFT");
        expect(selectionStore.getState().selectSeq).toBe(seq);
        expect(routes(api.calls)).toEqual(["DELETE /api/watchlist/NVDA", "GET /api/watchlist"]);
      });

      it("leaves the selection unchanged and refetches nothing when the DELETE fails", async () => {
        const seq = selectionStore.getState().selectSeq;
        const api = mockApi({
          "DELETE /api/watchlist/NVDA": { status: 500, body: { detail: "boom" } },
        });
        const err = await rejection(removeTicker("NVDA"));
        expect(err.status).toBe(500);
        expect(selectionStore.getState().selected).toBe("NVDA");
        expect(selectionStore.getState().selectSeq).toBe(seq);
        expect(routes(api.calls)).toEqual(["DELETE /api/watchlist/NVDA"]);
      });

      it("leaves the selection unchanged when an unselected row is removed", async () => {
        const seq = selectionStore.getState().selectSeq;
        mockApi({
          "DELETE /api/watchlist/AAPL": { status: 204 },
          "GET /api/watchlist": { status: 200, body: { tickers: remaining("AAPL") } },
        });
        await removeTicker("AAPL");
        expect(selectionStore.getState().selected).toBe("NVDA");
        expect(selectionStore.getState().selectSeq).toBe(seq);
      });

      it("selects the new first row when the selected last row is removed", async () => {
        selectTicker("MSFT");
        const seq = selectionStore.getState().selectSeq;
        let selectedAtRefetch: string | null | undefined;
        mockApi({
          "DELETE /api/watchlist/MSFT": { status: 204 },
          "GET /api/watchlist": () => {
            selectedAtRefetch = selectionStore.getState().selected;
            return { status: 200, body: { tickers: remaining("MSFT") } };
          },
        });
        await removeTicker("MSFT");
        expect(selectedAtRefetch).toBe("AAPL");
        expect(selectionStore.getState().selected).toBe("AAPL");
        expect(selectionStore.getState().selectSeq).toBe(seq);
      });
    });
  });

  describe("resetAccount", () => {
    it("applies the reset response, refetches watchlist and history, and keeps price series", async () => {
      accountStore.setState({ portfolio: { data: PORTFOLIO, status: "ready", error: null } });
      const series = { AAPL: [{ t: 1, v: 190 }] };
      marketStore.setState({ series });
      const api = mockApi({
        "POST /api/portfolio/reset": { status: 200, body: FRESH },
        "GET /api/watchlist": { status: 200, body: { tickers: [PYPL] } },
        "GET /api/portfolio/history": { status: 200, body: HISTORY },
      });
      const out = await resetAccount();
      expect(out).toEqual({ result: FRESH, changedTickers: [] });
      expect(accountStore.getState().portfolio.data).toEqual(FRESH);
      expect(routes(api.calls.slice(0, 1))).toEqual(["POST /api/portfolio/reset"]);
      expect(routes(api.calls.slice(1)).sort()).toEqual([
        "GET /api/portfolio/history",
        "GET /api/watchlist",
      ]);
      expect(marketStore.getState().series).toBe(series);
    });

    it("rejects when the reset itself fails and changes nothing", async () => {
      accountStore.setState({ portfolio: { data: PORTFOLIO, status: "ready", error: null } });
      const api = mockApi({
        "POST /api/portfolio/reset": { status: 500, body: { detail: "boom" } },
      });
      const err = await rejection(resetAccount());
      expect(err.detail).toBe("boom");
      expect(accountStore.getState().portfolio.data).toEqual(PORTFOLIO);
      expect(routes(api.calls)).toEqual(["POST /api/portfolio/reset"]);
    });

    describe("chat", () => {
      const CHAT_ITEM: ChatItem = {
        id: 1,
        message: { role: "user", content: "buy 1 AAPL", actions: null, created_at: FILL.executed_at },
        status: "failed",
        error: "The AI assistant couldn't respond.",
        retryable: true,
      };

      beforeEach(() => {
        _resetChatForTests();
        chatStore.setState({ items: [CHAT_ITEM], history: "ready", pending: true });
      });

      it("clears the chat after the reset succeeds", async () => {
        const { generation } = chatStore.getState();
        let itemsAtReset: number | undefined;
        mockApi({
          "POST /api/portfolio/reset": () => {
            itemsAtReset = chatStore.getState().items.length;
            return { status: 200, body: FRESH };
          },
          "GET /api/watchlist": { status: 200, body: { tickers: [PYPL] } },
          "GET /api/portfolio/history": { status: 200, body: HISTORY },
        });
        await resetAccount();
        expect(itemsAtReset).toBe(1); // nothing is cleared before the server confirms
        expect(chatStore.getState().items.length).toBe(0);
        expect(chatStore.getState().items).toEqual([]);
        expect(chatStore.getState().pending).toBe(false);
        expect(chatStore.getState().generation).toBeGreaterThan(generation);
      });

      it("leaves the chat untouched when the reset fails", async () => {
        const before = chatStore.getState();
        mockApi({ "POST /api/portfolio/reset": { status: 500, body: { detail: "boom" } } });
        await rejection(resetAccount());
        expect(chatStore.getState()).toBe(before);
      });
    });
  });
});
