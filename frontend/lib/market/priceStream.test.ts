// frontend/lib/market/priceStream.test.ts
// UI-05 status machine and backoff, baseline per open, and the shared reference-counted source.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeEventSource } from "@/testing/fakeEventSource";

import { marketStore } from "./marketStore";
import { _resetPriceStreamForTests, connectPrices, MAX_BACKOFF_MS, STREAM_URL } from "./priceStream";

const T0 = "2026-12-15T15:30:00.000Z";
const T1 = "2026-12-15T15:30:00.500Z";
const T2 = "2026-12-15T15:30:01.000Z";

function row(ticker: string, price: number, timestamp: string) {
  return {
    ticker,
    price,
    previous_price: price,
    reference_price: 100,
    direction: "flat",
    timestamp,
  };
}

const status = () => marketStore.getState().status;
const epoch = () => marketStore.getState().epoch;

describe("priceStream", () => {
  let releases: (() => void)[] = [];

  /** connectPrices, released automatically after the test. */
  function connect(): () => void {
    const release = connectPrices();
    releases.push(release);
    return release;
  }

  beforeEach(() => {
    _resetPriceStreamForTests();
    marketStore.setState(marketStore.getInitialState(), true);
    FakeEventSource.reset();
    releases = [];
  });

  afterEach(() => {
    for (const release of releases) release();
    _resetPriceStreamForTests();
    vi.useRealTimers();
  });

  describe("shared connection", () => {
    it("opens one EventSource on the stream URL for two subscribers", () => {
      connect();
      connect();
      expect(FakeEventSource.instances).toHaveLength(1);
      expect(FakeEventSource.latest().url).toBe(STREAM_URL);
    });

    it("keeps the source open until the last subscriber releases it", () => {
      const a = connect();
      const b = connect();
      const source = FakeEventSource.latest();
      a();
      expect(source.closed).toBe(false);
      b();
      expect(source.closed).toBe(true);
    });

    it("ignores a second call of the same release function", () => {
      const a = connect();
      connect();
      const source = FakeEventSource.latest();
      a();
      a();
      expect(source.closed).toBe(false);
    });

    it("opens a fresh source after a full release and resubscribe (StrictMode remount)", () => {
      const a = connect();
      a();
      connect();
      expect(FakeEventSource.instances).toHaveLength(2);
      expect(FakeEventSource.instances[0].closed).toBe(true);
      expect(FakeEventSource.latest().closed).toBe(false);
    });
  });

  describe("status", () => {
    it("is connecting before the first open", () => {
      connect();
      expect(status()).toBe("connecting");
    });

    it("is connected after open", () => {
      connect();
      FakeEventSource.latest().emitOpen();
      expect(status()).toBe("connected");
    });

    it("is reconnecting while the browser retries (CONNECTING after an error)", () => {
      connect();
      const source = FakeEventSource.latest();
      source.emitOpen();
      source.emitError(0);
      expect(status()).toBe("reconnecting");
      expect(source.closed).toBe(false);
      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it("is disconnected once the source is CLOSED, and the source is closed", () => {
      vi.useFakeTimers();
      connect();
      const source = FakeEventSource.latest();
      source.emitOpen();
      source.emitError(2);
      expect(status()).toBe("disconnected");
      expect(source.closed).toBe(true);
    });

    it("returns to connected when a retried source opens", () => {
      vi.useFakeTimers();
      connect();
      FakeEventSource.latest().emitError(2);
      vi.advanceTimersByTime(1000);
      FakeEventSource.latest().emitOpen();
      expect(status()).toBe("connected");
    });
  });

  describe("baseline", () => {
    it("applies the first message after each open as a baseline, and only that one", () => {
      vi.useFakeTimers();
      connect();
      let source = FakeEventSource.latest();
      source.emitOpen();
      expect(epoch()).toBe(0); // the epoch moves with the baseline's prices, not on open
      source.emitMessage({ prices: [row("AAPL", 190, T0)] });
      expect(epoch()).toBe(1);
      source.emitMessage({ prices: [row("AAPL", 191, T1)] });
      expect(epoch()).toBe(1);

      source.emitError(2);
      vi.advanceTimersByTime(1000);
      source = FakeEventSource.latest();
      source.emitOpen();
      source.emitMessage({ prices: [row("AAPL", 192, T2)] });
      expect(epoch()).toBe(2);
      expect(marketStore.getState().prices.AAPL.price).toBe(192);
    });

    it("treats the first message after a browser-level reconnect as a baseline", () => {
      connect();
      const source = FakeEventSource.latest();
      source.emitOpen();
      source.emitMessage({ prices: [row("AAPL", 190, T0)] });
      source.emitError(0);
      source.emitOpen();
      source.emitMessage({ prices: [row("AAPL", 190, T0)] });
      expect(epoch()).toBe(2);
    });
  });

  describe("malformed data", () => {
    it("ignores a message that is not JSON", () => {
      connect();
      const source = FakeEventSource.latest();
      source.emitOpen();
      source.emitMessage({ prices: [row("AAPL", 190, T0)] });
      const before = marketStore.getState();
      expect(() => source.emitRaw("not json")).not.toThrow();
      expect(marketStore.getState()).toBe(before);
    });

    it("ignores JSON without a prices array and keeps the pending baseline", () => {
      connect();
      const source = FakeEventSource.latest();
      source.emitOpen();
      expect(() => source.emitMessage({ prices: "nope" })).not.toThrow();
      expect(() => source.emitMessage(null)).not.toThrow();
      expect(epoch()).toBe(0);
      source.emitMessage({ prices: [row("AAPL", 190, T0)] });
      expect(epoch()).toBe(1);
    });
  });

  describe("backoff after CLOSED", () => {
    it("retries after 1, 2, 4, 8, 15 and 15 seconds for consecutive failures", () => {
      vi.useFakeTimers();
      connect();
      const delays = [1000, 2000, 4000, 8000, 15000, 15000];
      for (const delay of delays) {
        const count = FakeEventSource.instances.length;
        FakeEventSource.latest().emitError(2);
        vi.advanceTimersByTime(delay - 1);
        expect(FakeEventSource.instances).toHaveLength(count);
        vi.advanceTimersByTime(1);
        expect(FakeEventSource.instances).toHaveLength(count + 1);
      }
      expect(MAX_BACKOFF_MS).toBe(15000);
    });

    it("resets the next delay to 1 second after a successful open", () => {
      vi.useFakeTimers();
      connect();
      FakeEventSource.latest().emitError(2);
      vi.advanceTimersByTime(1000);
      FakeEventSource.latest().emitError(2);
      vi.advanceTimersByTime(2000);
      FakeEventSource.latest().emitOpen();

      const count = FakeEventSource.instances.length;
      FakeEventSource.latest().emitError(2);
      vi.advanceTimersByTime(999);
      expect(FakeEventSource.instances).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(FakeEventSource.instances).toHaveLength(count + 1);
    });

    it("cancels a pending retry when the last subscriber releases", () => {
      vi.useFakeTimers();
      const release = connect();
      FakeEventSource.latest().emitError(2);
      expect(vi.getTimerCount()).toBe(1);
      release();
      expect(vi.getTimerCount()).toBe(0); // the pending retry is cleared, not left to no-op
      vi.advanceTimersByTime(MAX_BACKOFF_MS * 2);
      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it("does not open a second source when resubscribed during a pending retry", () => {
      vi.useFakeTimers();
      const a = connect();
      FakeEventSource.latest().emitError(2);
      a();
      connect();
      vi.advanceTimersByTime(MAX_BACKOFF_MS * 2);
      const open = FakeEventSource.instances.filter((s) => !s.closed);
      expect(open).toHaveLength(1);
    });
  });
});
