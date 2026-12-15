"use client";

import { useCallback, useEffect, useState } from "react";
import ChatPanel from "./ChatPanel";
import Header from "./Header";
import Heatmap from "./Heatmap";
import MainChart from "./MainChart";
import PnlChart from "./PnlChart";
import PositionsTable from "./PositionsTable";
import ResetDialog from "./ResetDialog";
import TradeBar from "./TradeBar";
import Watchlist from "./Watchlist";
import { usePriceStream, usePriceVersion } from "@/hooks/usePriceStream";
import { api, ApiError } from "@/lib/api";
import { computeLivePortfolio } from "@/lib/portfolio";
import { PriceStore } from "@/lib/priceStore";
import type { Portfolio, Snapshot, WatchlistItem } from "@/lib/types";

const HISTORY_REFRESH_MS = 60_000;

export default function Terminal() {
  const [store] = useState(() => new PriceStore());
  const connection = usePriceStream(store);
  usePriceVersion(store); // re-render on every tick

  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tradeTicker, setTradeTicker] = useState("");
  const [chatOpen, setChatOpen] = useState(true);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const fail = (e: unknown) => setLoadError(e instanceof ApiError ? e.detail : "Couldn't load data.");

  const refreshPortfolio = useCallback(
    () =>
      api.getPortfolio().then((p) => {
        setPortfolio(p);
        setLoadError(null);
      }),
    [],
  );
  const refreshWatchlist = useCallback(() => api.getWatchlist().then((w) => setWatchlist(w.tickers ?? [])), []);
  const refreshHistory = useCallback(() => api.getHistory().then((h) => setSnapshots(h.snapshots ?? [])), []);
  const refreshAll = useCallback(
    () => Promise.all([refreshPortfolio(), refreshWatchlist(), refreshHistory()]).catch(fail),
    [refreshPortfolio, refreshWatchlist, refreshHistory],
  );

  useEffect(() => {
    void refreshAll();
    const id = setInterval(() => void refreshHistory().catch(() => {}), HISTORY_REFRESH_MS);
    return () => clearInterval(id);
  }, [refreshAll, refreshHistory]);

  const live = computeLivePortfolio(portfolio, (t) => store.get(t));

  // Default the chart (and trade ticker) to the first watchlist entry.
  const activeTicker = selected ?? watchlist[0]?.ticker ?? live?.positions[0]?.ticker ?? null;
  const tradeValue = tradeTicker || activeTicker || "";

  const select = useCallback((ticker: string) => {
    setSelected(ticker);
    setTradeTicker(ticker);
  }, []);

  const trade = async (ticker: string, quantity: number, side: "buy" | "sell") => {
    const result = await api.trade(ticker, quantity, side);
    setPortfolio((p) => (p ? { ...p, cash_balance: result.cash_balance } : p));
    void Promise.all([refreshPortfolio(), refreshHistory(), refreshWatchlist()]).catch(fail);
    return result;
  };

  const addTicker = async (ticker: string) => {
    const item = await api.addTicker(ticker);
    setWatchlist((w) => (w.some((x) => x.ticker === item.ticker) ? w : [...w, item]));
    void Promise.all([refreshWatchlist(), refreshPortfolio()]).catch(fail);
  };

  const removeTicker = async (ticker: string) => {
    await api.removeTicker(ticker);
    setWatchlist((w) => w.filter((x) => x.ticker !== ticker));
    if (selected === ticker) setSelected(null);
    void Promise.all([refreshWatchlist(), refreshPortfolio()]).catch(fail);
  };

  const confirmReset = async () => {
    setResetBusy(true);
    setResetError(null);
    try {
      const p = await api.reset();
      setPortfolio(p);
      setSelected(null);
      setTradeTicker("");
      setResetOpen(false);
      await Promise.all([refreshWatchlist(), refreshHistory()]).catch(fail);
      setChatKey((k) => k + 1);
    } catch (e) {
      setResetError(e instanceof ApiError ? e.detail : "Reset failed. Try again.");
    } finally {
      setResetBusy(false);
    }
  };

  // Remount the chat after a reset so it reloads the (now empty) history.
  const [chatKey, setChatKey] = useState(0);
  const closeReset = useCallback(() => setResetOpen(false), []);

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:min-h-0 lg:overflow-hidden">
      <Header
        totalValue={live?.totalValue ?? null}
        cash={live?.cash ?? null}
        unrealizedPnl={live?.unrealizedPnl ?? null}
        costBasis={live?.costBasis ?? null}
        connection={connection}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((o) => !o)}
        onReset={() => {
          setResetError(null);
          setResetOpen(true);
        }}
      />
      {loadError ? (
        <div role="alert" data-testid="load-error" className="border-b border-down/40 bg-down/10 px-4 py-1.5 text-[12px] text-down">
          {loadError}
        </div>
      ) : null}

      <div className="flex flex-1 flex-col gap-1 p-1 lg:min-h-0 lg:flex-row">
        <div className="h-[420px] shrink-0 lg:h-auto lg:w-[280px]">
          <Watchlist
            items={watchlist}
            store={store}
            selected={activeTicker}
            onSelect={select}
            onAdd={addTicker}
            onRemove={removeTicker}
          />
        </div>

        <main className="flex min-w-0 flex-1 flex-col gap-1 lg:min-h-0">
          <div className="h-[320px] shrink-0 lg:h-auto lg:min-h-0 lg:shrink lg:flex-[1.2]">
            <MainChart
              ticker={activeTicker}
              latest={activeTicker ? store.get(activeTicker) : undefined}
              points={activeTicker ? store.getHistory(activeTicker) : []}
            />
          </div>
          <TradeBar ticker={tradeValue} onTickerChange={setTradeTicker} onTrade={trade} />
          <div className="grid shrink-0 grid-cols-1 gap-1 md:grid-cols-2 lg:min-h-0 lg:shrink lg:flex-1">
            <div className="h-[260px] lg:h-auto lg:min-h-0">
              <Heatmap positions={live?.positions ?? []} onSelect={select} />
            </div>
            <div className="h-[260px] lg:h-auto lg:min-h-0">
              <PnlChart snapshots={snapshots} liveTotal={live?.totalValue ?? null} liveTime={store.lastTick} />
            </div>
          </div>
          <div className="h-[240px] shrink-0 lg:h-auto lg:min-h-0 lg:shrink lg:flex-[0.75]">
            <PositionsTable positions={live?.positions ?? []} selected={activeTicker} onSelect={select} />
          </div>
        </main>

        <div className={`h-[520px] shrink-0 lg:h-auto lg:w-[360px] ${chatOpen ? "flex" : "hidden"}`}>
          <ChatPanel
            key={chatKey}
            open={chatOpen}
            onClose={() => setChatOpen(false)}
            onActions={() => void refreshAll()}
          />
        </div>
      </div>

      <ResetDialog open={resetOpen} busy={resetBusy} error={resetError} onConfirm={confirmReset} onCancel={closeReset} />
    </div>
  );
}
