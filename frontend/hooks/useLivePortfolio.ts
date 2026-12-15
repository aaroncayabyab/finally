// frontend/hooks/useLivePortfolio.ts
// The portfolio resource valued at live SSE prices (UI-08, UI-04). One derivePortfolio call over
// one portfolio object and one price set, so the header never mixes old cash with new positions.
"use client";

import { useMemo } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { accountStore } from "@/lib/account/accountStore";
import { marketStore } from "@/lib/market/marketStore";
import { derivePortfolio, type LivePortfolio } from "@/lib/portfolio/derive";

const NO_TICKERS: readonly string[] = [];

/** The live portfolio, or null until GET /api/portfolio has returned data once. */
export function useLivePortfolio(): LivePortfolio | null {
  const portfolio = useStore(accountStore, (s) => s.portfolio.data);
  const tickers = useMemo(
    () => (portfolio ? portfolio.positions.map((p) => p.ticker) : NO_TICKERS),
    [portfolio],
  );
  // Only the held tickers' prices: a tick on an unheld ticker yields a shallow-equal array.
  const prices = useStore(
    marketStore,
    useShallow((s) => tickers.map((t) => s.prices[t]?.price ?? null)),
  );
  return useMemo(() => {
    if (!portfolio) return null;
    const live: Record<string, number | null> = {};
    tickers.forEach((t, i) => {
      live[t] = prices[i] ?? null;
    });
    return derivePortfolio(portfolio, live);
  }, [portfolio, tickers, prices]);
}
