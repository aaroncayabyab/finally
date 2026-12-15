// frontend/lib/market/priceStream.ts
// The one EventSource on GET /api/stream/prices (backend/app/market/stream.py), shared by
// reference count so StrictMode and remounts never open a second connection (UI-03).
// Status (UI-05): connecting until the first open, connected on open, reconnecting while the
// browser retries by itself (CONNECTING after an error), disconnected once it gives up
// (CLOSED, e.g. a non-200 from the dev proxy). From CLOSED a new EventSource opens after
// 1, 2, 4, 8 and then 15 s (capped); a successful open resets the delay.
// The EventSource is created only from connectPrices(), never at module scope: the static
// export prerenders this module where EventSource does not exist.
import { applyEvent, setStatus } from "./marketStore";

export const STREAM_URL = "/api/stream/prices";
export const MAX_BACKOFF_MS = 15000;

const BASE_BACKOFF_MS = 1000;

let es: EventSource | null = null;
let refs = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let attempt = 0;
let awaitingBaseline = false;

function clearRetry(): void {
  if (retryTimer !== undefined) {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }
}

function open(): void {
  const source = new EventSource(STREAM_URL);
  es = source;

  source.onopen = () => {
    if (es !== source) return;
    attempt = 0;
    awaitingBaseline = true; // the next event is the full state after (re)connecting
    setStatus("connected");
  };

  source.onmessage = (event: MessageEvent) => {
    if (es !== source) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return; // malformed data is dropped
    }
    const rows =
      parsed !== null && typeof parsed === "object" && "prices" in parsed ? parsed.prices : null;
    if (!Array.isArray(rows)) return;
    const baseline = awaitingBaseline;
    awaitingBaseline = false;
    applyEvent(rows, { baseline });
  };

  source.onerror = () => {
    if (es !== source) return;
    if (source.readyState === EventSource.CONNECTING) {
      setStatus("reconnecting"); // the browser retries on its own after the server's retry
      return;
    }
    // CLOSED: the browser gave up, so retry ourselves with capped exponential backoff.
    source.close();
    es = null;
    setStatus("disconnected");
    if (refs > 0) {
      const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
      attempt += 1;
      clearRetry();
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        if (refs > 0 && es === null) open();
      }, delay);
    }
  };
}

/** Subscribe to live prices. Returns the release function (use it as an effect cleanup). */
export function connectPrices(): () => void {
  refs += 1;
  if (refs === 1 && es === null && retryTimer === undefined) {
    attempt = 0;
    setStatus("connecting");
    open();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    refs -= 1;
    if (refs === 0) {
      clearRetry();
      es?.close();
      es = null;
      awaitingBaseline = false;
    }
  };
}

/** Close everything and zero the module state. Tests only. */
export function _resetPriceStreamForTests(): void {
  clearRetry();
  es?.close();
  es = null;
  refs = 0;
  attempt = 0;
  awaitingBaseline = false;
}
