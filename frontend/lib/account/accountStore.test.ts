// frontend/lib/account/accountStore.test.ts
// Server state: loading only before first data, stale data kept on failure, and the most
// recently started request wins whatever order responses arrive in (edge UI-07, PFUI-02).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Portfolio, Snapshot } from "@/lib/api/types";
import { mockApi } from "@/testing/mockApi";

import {
  _resetAccountForTests,
  accountStore,
  refreshHistory,
  refreshPortfolio,
  setPortfolio,
} from "./accountStore";

const portfolio = (cash: number): Portfolio => ({
  cash_balance: cash,
  total_value: cash,
  unrealized_pnl: 0,
  positions: [],
});

type Reply = { status: number; body?: unknown };

/** A fetch stub whose responses are released by hand, in any order. */
function deferredFetch(): { release: (index: number, reply: Reply) => void; count: () => number } {
  const pending: ((reply: Reply) => void)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(({ status, body }) =>
            resolve(
              new Response(JSON.stringify(body ?? null), {
                status,
                headers: { "Content-Type": "application/json" },
              }),
            ),
          );
        }),
    ),
  );
  return { release: (i, reply) => pending[i](reply), count: () => pending.length };
}

const resource = () => accountStore.getState().portfolio;

describe("accountStore", () => {
  beforeEach(() => _resetAccountForTests());
  afterEach(() => vi.unstubAllGlobals());

  describe("ordering", () => {
    it("keeps the response of the most recently started refresh when the first resolves last", async () => {
      const api = deferredFetch();
      const first = refreshPortfolio();
      const second = refreshPortfolio();
      expect(api.count()).toBe(2);
      api.release(1, { status: 200, body: portfolio(2) });
      await second;
      api.release(0, { status: 200, body: portfolio(1) });
      await first;
      expect(resource().data?.cash_balance).toBe(2);
      expect(resource().status).toBe("ready");
    });

    it("ignores a stale failure that arrives after a newer success", async () => {
      const api = deferredFetch();
      const first = refreshPortfolio();
      const second = refreshPortfolio();
      api.release(1, { status: 200, body: portfolio(2) });
      await second;
      api.release(0, { status: 500, body: { detail: "boom" } });
      await first;
      expect(resource()).toEqual({ data: portfolio(2), status: "ready", error: null });
    });

    it("discards a refresh that was in flight when setPortfolio ran", async () => {
      const api = deferredFetch();
      const late = refreshPortfolio();
      setPortfolio(portfolio(10000));
      api.release(0, { status: 200, body: portfolio(5) });
      await late;
      expect(resource().data?.cash_balance).toBe(10000);
    });

    it("applies a refresh started after setPortfolio", async () => {
      const api = deferredFetch();
      setPortfolio(portfolio(10000));
      const next = refreshPortfolio();
      api.release(0, { status: 200, body: portfolio(9000) });
      await next;
      expect(resource().data?.cash_balance).toBe(9000);
    });

    it("keeps the newest-started history response when interval and trade refetches overlap", async () => {
      const api = deferredFetch();
      const older: Snapshot[] = [{ total_value: 1, recorded_at: "2026-12-15T12:00:00Z" }];
      const newer: Snapshot[] = [...older, { total_value: 2, recorded_at: "2026-12-15T12:01:00Z" }];
      const interval = refreshHistory();
      const afterTrade = refreshHistory();
      api.release(1, { status: 200, body: { snapshots: newer } });
      await afterTrade;
      api.release(0, { status: 200, body: { snapshots: older } });
      await interval;
      expect(accountStore.getState().history.data).toEqual(newer);
    });

    it("sequences each resource independently", async () => {
      const api = deferredFetch();
      const p = refreshPortfolio();
      const h = refreshHistory();
      api.release(1, { status: 200, body: { snapshots: [] } });
      api.release(0, { status: 200, body: portfolio(7) });
      await Promise.all([p, h]);
      expect(resource().data?.cash_balance).toBe(7);
      expect(accountStore.getState().history.data).toEqual([]);
    });
  });

  describe("status and errors", () => {
    it("records an error with no data when the first refresh fails", async () => {
      mockApi({ "GET /api/portfolio": { status: 500, body: { detail: "boom" } } });
      await refreshPortfolio();
      expect(resource()).toEqual({ data: null, status: "error", error: "boom" });
    });

    it("keeps data and status ready when a later refresh fails, then clears the error", async () => {
      mockApi({ "GET /api/portfolio": { status: 200, body: portfolio(1) } });
      await refreshPortfolio();
      mockApi({ "GET /api/portfolio": { status: 500, body: { detail: "boom" } } });
      await refreshPortfolio();
      expect(resource()).toEqual({ data: portfolio(1), status: "ready", error: "boom" });
      mockApi({ "GET /api/portfolio": { status: 200, body: portfolio(2) } });
      await refreshPortfolio();
      expect(resource()).toEqual({ data: portfolio(2), status: "ready", error: null });
    });

    it("is loading only while no data exists", async () => {
      const api = deferredFetch();
      const first = refreshPortfolio();
      expect(resource().status).toBe("loading");
      api.release(0, { status: 200, body: portfolio(1) });
      await first;
      const second = refreshPortfolio();
      expect(resource().status).toBe("ready");
      api.release(1, { status: 200, body: portfolio(2) });
      await second;
      expect(resource().status).toBe("ready");
    });

    it("never throws from a refresh", async () => {
      mockApi({});
      await expect(refreshPortfolio()).resolves.toBeUndefined();
      expect(resource().error).toBe("Not Found");
    });
  });

  it("_resetAccountForTests restores idle resources and the request counters", async () => {
    const api = deferredFetch();
    const stale = refreshPortfolio();
    _resetAccountForTests();
    expect(resource()).toEqual({ data: null, status: "idle", error: null });
    const fresh = refreshPortfolio();
    api.release(1, { status: 200, body: portfolio(3) });
    await fresh;
    api.release(0, { status: 200, body: portfolio(4) });
    await stale;
    expect(resource().data?.cash_balance).toBe(3);
  });
});
