// frontend/features/Workstation.tsx
// The page shell (02-UI-SPEC "Layout"): opens the live price stream, loads server state, keeps a
// ticker selected and lays out every panel. From lg up it is a fixed-height app shell: a 64 px
// header over a grid of watchlist | center column | chat slot, where the center column scrolls
// internally. Below lg it is one scrolling column. The chat aside is reserved for Phase 3
// (02-UI-SPEC "Phase 3 Reservations").
"use client";

import { useEffect, useMemo } from "react";

import { Toaster } from "@/components/Toaster";
import { MainChart } from "@/features/chart/MainChart";
import { Header } from "@/features/header/Header";
import { Heatmap } from "@/features/heatmap/Heatmap";
import { PnlChart } from "@/features/pnl/PnlChart";
import { PositionsTable } from "@/features/positions/PositionsTable";
import { TradeBar } from "@/features/trade/TradeBar";
import { WatchlistPanel } from "@/features/watchlist/WatchlistPanel";
import {
  loadAll,
  usePortfolioResource,
  useWatchlistResource,
} from "@/lib/account/accountStore";
import { connectPrices } from "@/lib/market/priceStream";
import { reconcileSelection } from "@/lib/ui/selectionStore";

/**
 * Default selection (MKT-04): the first watchlist ticker, else the first position, re-checked
 * whenever either list changes. It waits for the watchlist so the selection never flickers to
 * null while loading. Its own component, so a refetch re-renders nothing else in the shell.
 */
function SelectionSync() {
  const watchlist = useWatchlistResource();
  const portfolio = usePortfolioResource();
  const watchlistTickers = useMemo(
    () => watchlist.data?.map((entry) => entry.ticker) ?? [],
    [watchlist.data],
  );
  const positionTickers = useMemo(
    () => portfolio.data?.positions.map((position) => position.ticker) ?? [],
    [portfolio.data],
  );
  const watchlistLoaded = watchlist.data !== null;

  useEffect(() => {
    // Writes the selection store (only on change), not React state.
    if (watchlistLoaded) reconcileSelection(watchlistTickers, positionTickers);
  }, [watchlistLoaded, watchlistTickers, positionTickers]);

  return null;
}

export function Workstation() {
  useEffect(() => connectPrices(), []);

  useEffect(() => {
    void loadAll();
  }, []);

  return (
    <div className="lg:flex lg:h-dvh lg:flex-col">
      <SelectionSync />
      <Header />
      {/* No column gap: CSS grid would put a gutter beside the empty chat track too. The 16 px
          horizontal gutter is the center column's left padding instead (Phase 3 pads the chat). */}
      <main className="grid grid-cols-1 gap-y-4 p-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[272px_minmax(0,1fr)_auto] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[304px_minmax(0,1fr)_auto]">
        <div className="grid max-h-[320px] min-w-0 grid-rows-[minmax(0,1fr)] lg:max-h-none lg:min-h-0">
          <WatchlistPanel />
        </div>
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:pl-4">
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="flex flex-col gap-4 *:shrink-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
              <MainChart />
              <TradeBar />
              <div className="@container">
                <div className="grid grid-cols-1 gap-4 @min-[640px]:grid-cols-2">
                  <Heatmap />
                  <PnlChart />
                </div>
              </div>
              <PositionsTable />
            </div>
            {/* The toast stack's positioned ancestor: the viewport bottom while the page scrolls
                (below lg), the center column outside its scrolling body from lg up. */}
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 lg:absolute lg:inset-0">
              <Toaster />
            </div>
          </div>
        </div>
        {/* Empty until Phase 3: `empty:hidden` also keeps it from adding a row gap below lg. */}
        <aside
          data-slot="chat"
          data-testid="chat-slot"
          aria-label="AI assistant"
          className="empty:hidden"
        />
      </main>
    </div>
  );
}
