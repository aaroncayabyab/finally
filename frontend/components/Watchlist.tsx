"use client";

import { useState, type FormEvent } from "react";
import Panel from "./Panel";
import WatchlistRow from "./WatchlistRow";
import { ApiError } from "@/lib/api";
import { isValidTicker, normalizeTicker } from "@/lib/ticker";
import type { PriceStore } from "@/lib/priceStore";
import type { WatchlistItem } from "@/lib/types";

interface WatchlistProps {
  items: WatchlistItem[];
  store: PriceStore;
  selected: string | null;
  onSelect: (ticker: string) => void;
  onAdd: (ticker: string) => Promise<unknown>;
  onRemove: (ticker: string) => Promise<unknown>;
}

const message = (e: unknown) => (e instanceof ApiError ? e.detail : "Something went wrong. Try again.");

export default function Watchlist({ items, store, selected, onSelect, onAdd, onRemove }: WatchlistProps) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ticker = normalizeTicker(draft);
    if (!ticker) return;
    if (!isValidTicker(ticker)) {
      setError("Use 1–5 letters, optionally with a class suffix like BRK.B.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAdd(ticker);
      setDraft("");
      onSelect(ticker);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ticker: string) => {
    setRemoving(ticker);
    setError(null);
    try {
      await onRemove(ticker);
    } catch (err) {
      setError(message(err));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Panel title="Watchlist" meta={`${items.length} tickers`} testId="watchlist" bodyClassName="flex flex-col">
      <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="watchlist-rows">
        {items.map((item) => {
          const live = store.get(item.ticker);
          return (
            <WatchlistRow
              key={item.ticker}
              ticker={item.ticker}
              price={live?.price ?? item.price}
              reference={live?.reference_price ?? item.reference_price}
              points={store.getHistory(item.ticker)}
              selected={selected === item.ticker}
              onSelect={onSelect}
              onRemove={remove}
              removing={removing === item.ticker}
            />
          );
        })}
        {items.length === 0 ? (
          <li className="px-3 py-6 text-[12px] text-dim">Your watchlist is empty. Add a ticker below to start streaming it.</li>
        ) : null}
      </ul>
      <form onSubmit={submit} className="shrink-0 border-t border-rule p-2" data-testid="watchlist-add-form">
        <div className="flex gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            placeholder="Add ticker"
            aria-label="Ticker to add"
            maxLength={8}
            data-testid="watchlist-add-input"
            className="w-semi min-w-0 flex-1 rounded-sm border border-rule-strong bg-ink px-2 py-1 text-[13px] text-bright uppercase placeholder:text-dim placeholder:normal-case"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            data-testid="watchlist-add-button"
            className="rounded-sm border border-blue/60 px-2.5 text-[12px] font-semibold text-blue hover:bg-blue/10 disabled:opacity-40"
          >
            {busy ? "Adding…" : "Add"}
          </button>
        </div>
        {error ? (
          <p role="alert" data-testid="watchlist-error" className="mt-1.5 text-[11px] text-down">
            {error}
          </p>
        ) : null}
      </form>
    </Panel>
  );
}
