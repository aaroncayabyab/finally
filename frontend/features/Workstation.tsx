// frontend/features/Workstation.tsx
// The page shell: opens the live price stream, loads server state and lays out the panels,
// with the chat sidebar slot reserved for Phase 3 (02-UI-SPEC "Phase 3 Reservations").
"use client";

import { useEffect } from "react";

import { WatchlistPanel } from "@/features/watchlist/WatchlistPanel";
import { loadAll } from "@/lib/account/accountStore";
import { connectPrices } from "@/lib/market/priceStream";

export function Workstation() {
  useEffect(() => connectPrices(), []);

  useEffect(() => {
    void loadAll();
  }, []);

  return (
    <main className="grid min-h-screen grid-cols-[minmax(0,1fr)_auto] gap-4 p-4">
      <div className="min-w-0">
        <WatchlistPanel />
      </div>
      <aside data-slot="chat" data-testid="chat-slot" aria-label="AI assistant" />
    </main>
  );
}
