import { RingBuffer } from "./ringBuffer";
import type { PriceUpdate } from "./types";

/** About 5 minutes of 500 ms ticks. */
export const HISTORY_POINTS = 600;

export interface PricePoint {
  t: number; // epoch ms
  p: number;
}

/**
 * Latest price plus a ring buffer of recent prices for every ticker, fed by the
 * SSE stream. Shared by the watchlist sparklines and the main chart.
 */
export class PriceStore {
  private latest = new Map<string, PriceUpdate>();
  private history = new Map<string, RingBuffer<PricePoint>>();
  private listeners = new Set<() => void>();
  private version = 0;
  /** Wall-clock time (epoch ms) of the last tick received. */
  lastTick = 0;

  constructor(private capacity = HISTORY_POINTS) {}

  ingest(updates: PriceUpdate[]): void {
    for (const u of updates) {
      if (typeof u?.ticker !== "string" || typeof u.price !== "number") continue;
      this.latest.set(u.ticker, u);
      let buf = this.history.get(u.ticker);
      if (!buf) {
        buf = new RingBuffer<PricePoint>(this.capacity);
        this.history.set(u.ticker, buf);
      }
      const t = Date.parse(u.timestamp);
      const time = Number.isNaN(t) ? Date.now() : t;
      const last = buf.last();
      // The stream resends unchanged state (e.g. on reconnect or slow Massive polls);
      // only a new timestamp adds a point.
      if (!last || last.t !== time) buf.push({ t: time, p: u.price });
    }
    this.lastTick = Date.now();
    this.version++;
    this.listeners.forEach((l) => l());
  }

  get(ticker: string): PriceUpdate | undefined {
    return this.latest.get(ticker);
  }

  getHistory(ticker: string): PricePoint[] {
    return this.history.get(ticker)?.toArray() ?? [];
  }

  getVersion = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}
