// frontend/features/watchlist/AddTickerForm.tsx
// The watchlist add form (02-UI-SPEC "Watchlist panel", MKT-03): validated client-side with
// the server's rule, a duplicate is a muted notice that highlights the existing row, and a
// server rejection shows its detail verbatim. One request per add: while one is in flight
// the input is read-only and the button is busy.
"use client";

import { Plus } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { addTicker } from "@/lib/account/actions";
import { ApiError, NETWORK_ERROR } from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { highlightTickers } from "@/lib/ui/highlightStore";
import { normalizeTicker, TICKER_MAX_LENGTH, tickerError } from "@/lib/validation";

/** The one message line under the input: an error (down ink, alert) or a notice (muted). */
export type WatchlistMessage = { kind: "error" | "notice"; text: string };

export type AddTickerFormProps = {
  /** The watched tickers in server order, or null before the first load. */
  tickers: readonly string[] | null;
  /** The panel owns the line so a remove failure renders in the same place. */
  message: WatchlistMessage | null;
  onMessage: (message: WatchlistMessage | null) => void;
};

export function AddTickerForm({ tickers, message, onMessage }: AddTickerFormProps) {
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState(false);
  // A ref guards the in-flight state synchronously, so a double click sends one request even
  // before React re-renders the button as disabled.
  const inFlight = useRef(false);

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (inFlight.current) return;
    setValue(e.target.value.toUpperCase());
    if (message !== null) onMessage(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && !inFlight.current) {
      setValue("");
      if (message !== null) onMessage(null);
    }
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (inFlight.current) return;
    const invalid = tickerError(value);
    if (invalid !== null) {
      onMessage({ kind: "error", text: invalid });
      return;
    }
    const ticker = normalizeTicker(value);
    if (tickers?.includes(ticker)) {
      onMessage({ kind: "notice", text: `${ticker} is already on your watchlist.` });
      highlightTickers([ticker], "user"); // glow the existing row
      // The ticker passed TICKER_PATTERN (letters and a dot), so it is safe inside the quotes.
      document
        .querySelector(`[data-testid="watchlist-row-${ticker}"]`)
        ?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    inFlight.current = true;
    setAdding(true);
    onMessage(null);
    try {
      const { result } = await addTicker(ticker);
      setValue("");
      highlightTickers([result.ticker], "user"); // glow the row just added
    } catch (err) {
      onMessage({ kind: "error", text: err instanceof ApiError ? err.detail : NETWORK_ERROR });
    } finally {
      inFlight.current = false;
      setAdding(false);
    }
  };

  const isError = message?.kind === "error";

  return (
    <form onSubmit={onSubmit} noValidate className="shrink-0 px-3 pt-0 pb-2">
      <div className="flex items-center gap-2">
        <Input
          data-testid="watchlist-add-input"
          aria-label="Ticker to add"
          placeholder="e.g. PYPL"
          mono
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={TICKER_MAX_LENGTH}
          value={value}
          readOnly={adding}
          invalid={isError}
          onChange={onChange}
          onKeyDown={onKeyDown}
          className="flex-1"
        />
        <Button
          type="submit"
          variant="submit"
          data-testid="watchlist-add-submit"
          aria-label="Add ticker to watchlist"
          icon={<Plus aria-hidden="true" />}
          loading={adding}
          loadingLabel="Adding…"
        >
          Add ticker
        </Button>
      </div>
      {message !== null && (
        <p
          data-testid={isError ? "watchlist-add-error" : "watchlist-add-notice"}
          role={isError ? "alert" : undefined}
          className={cn("mt-1 text-xs leading-4", isError ? "text-down" : "text-ink-muted")}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
