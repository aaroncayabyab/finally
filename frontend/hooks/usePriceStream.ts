"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { PriceStore } from "@/lib/priceStore";
import type { ConnectionState, PriceUpdate } from "@/lib/types";

const STREAM_URL = "/api/stream/prices";
const RETRY_MS = 3000;

/**
 * One EventSource for the whole app, feeding the shared PriceStore.
 * EventSource retries on its own while CONNECTING; if the browser gives up
 * (CLOSED, e.g. the server returned an error page) we reconnect manually.
 */
export function usePriceStream(store: PriceStore): ConnectionState {
  const [state, setState] = useState<ConnectionState>("reconnecting");

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      es = new EventSource(STREAM_URL);
      es.onopen = () => setState("connected");
      es.onmessage = (ev: MessageEvent<string>) => {
        try {
          const data = JSON.parse(ev.data) as { prices?: PriceUpdate[] };
          if (Array.isArray(data.prices)) store.ingest(data.prices);
          setState("connected");
        } catch {
          // Ignore malformed frames; the next tick carries full state.
        }
      };
      es.onerror = () => {
        if (!es || disposed) return;
        if (es.readyState === EventSource.CLOSED) {
          setState("disconnected");
          es.close();
          retry = setTimeout(connect, RETRY_MS);
        } else {
          setState("reconnecting");
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      es?.close();
    };
  }, [store]);

  return state;
}

/** Re-render on every price tick. */
export function usePriceVersion(store: PriceStore): number {
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}
