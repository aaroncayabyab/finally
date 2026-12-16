// frontend/features/trade/TradeBar.tsx
// The trade bar (02-UI-SPEC "Trade bar", PFUI-04): ticker and quantity fields, Buy and Sell,
// and an inline message area. Validation runs on click, before any request. One click sends one
// trade, and nothing looks filled until the server answers 2xx: the toast and the cleared
// quantity follow the response, with the server's own quantity and price (T-02-19). There is no
// form element and no key handler, so Enter or a stray shortcut cannot place an order (T-02-20).
// Trading is never gated on the connection status: the server prices from its own cache.
"use client";

import { AlertCircle, ArrowDownRight, ArrowUpRight } from "lucide-react";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { trade } from "@/lib/account/actions";
import { ApiError, NETWORK_ERROR } from "@/lib/api/client";
import type { Side } from "@/lib/api/types";
import { formatPrice, formatQty } from "@/lib/format";
import { selectionStore } from "@/lib/ui/selectionStore";
import { pushToast } from "@/lib/ui/toastStore";
import {
  normalizeTicker,
  parseQuantity,
  TICKER_MAX_LENGTH,
  tickerError,
} from "@/lib/validation";

type Field = "ticker" | "quantity";

export function TradeBar() {
  const titleId = useId();
  const messageId = useId();
  const [ticker, setTicker] = useState("");
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<Field | null>(null);
  const [pending, setPending] = useState<Side | null>(null);

  const tickerInput = useRef<HTMLInputElement>(null);
  /** Set synchronously on click, so a double click cannot send a second order. */
  const inFlight = useRef(false);
  /** The user typed in the ticker field since the last prefill. */
  const edited = useRef(false);

  // Prefill the ticker from explicit selections (selectSeq), unless that would overwrite the
  // user: a trade is in flight, the field has focus, or it was edited since the last prefill.
  useEffect(
    () =>
      selectionStore.subscribe((state, prev) => {
        if (state.selectSeq === prev.selectSeq || state.selected === null) return;
        if (inFlight.current || edited.current) return;
        if (tickerInput.current !== null && document.activeElement === tickerInput.current) return;
        setTicker(state.selected);
        setError(null);
        setInvalidField(null);
      }),
    [],
  );

  const clearMessage = () => {
    setError(null);
    setInvalidField(null);
  };

  const onTickerChange = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value.toUpperCase();
    // An emptied field has nothing to protect, so selections may prefill it again.
    edited.current = next !== "";
    setTicker(next);
    clearMessage();
  };

  const onQuantityChange = (e: ChangeEvent<HTMLInputElement>) => {
    setQuantity(e.target.value);
    clearMessage();
  };

  const submit = async (side: Side) => {
    if (inFlight.current) return;
    const badTicker = tickerError(ticker);
    if (badTicker !== null) {
      setError(badTicker);
      setInvalidField("ticker");
      return;
    }
    const qty = parseQuantity(quantity);
    if (!qty.ok) {
      setError(qty.error);
      setInvalidField("quantity");
      return;
    }

    inFlight.current = true;
    setPending(side);
    clearMessage();
    try {
      // Resolves only after a 2xx; the action has already refetched portfolio and history.
      const { result } = await trade({ ticker: normalizeTicker(ticker), side, quantity: qty.value });
      const verb = side === "buy" ? "Bought" : "Sold";
      pushToast(
        "success",
        `${verb} ${formatQty(result.quantity)} ${result.ticker} at ${formatPrice(result.price)}`,
      );
      setQuantity(""); // a second click without retyping fails validation, not repeats the order
      clearMessage();
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : NETWORK_ERROR); // verbatim, never rewritten
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  };

  const busy = pending !== null;
  const label = tickerError(ticker) === null ? ` ${normalizeTicker(ticker)}` : "";

  return (
    <section
      aria-labelledby={titleId}
      className="flex h-16 items-center gap-2 rounded-lg border border-border bg-panel px-4 py-3"
    >
      <h2
        id={titleId}
        className="shrink-0 text-xs leading-4 font-semibold tracking-[0.06em] text-ink-muted uppercase"
      >
        Trade
      </h2>
      <Input
        ref={tickerInput}
        size="lg"
        mono
        data-testid="trade-ticker"
        aria-label="Ticker"
        placeholder="AAPL"
        autoComplete="off"
        spellCheck={false}
        maxLength={TICKER_MAX_LENGTH}
        value={ticker}
        onChange={onTickerChange}
        readOnly={busy}
        invalid={invalidField === "ticker"}
        aria-describedby={invalidField === "ticker" ? messageId : undefined}
        className="w-28 shrink-0"
      />
      <Input
        size="lg"
        data-testid="trade-quantity"
        aria-label="Quantity"
        placeholder="Qty"
        inputMode="decimal"
        autoComplete="off"
        value={quantity}
        onChange={onQuantityChange}
        readOnly={busy}
        invalid={invalidField === "quantity"}
        aria-describedby={invalidField === "quantity" ? messageId : undefined}
        className="w-28 shrink-0 tabular-nums"
      />
      <Button
        variant="buy"
        size="lg"
        data-testid="trade-buy"
        icon={<ArrowUpRight aria-hidden="true" />}
        loading={pending === "buy"}
        loadingLabel="Buying…"
        disabled={busy}
        onClick={() => void submit("buy")}
      >
        {`Buy${label}`}
      </Button>
      <Button
        variant="sell"
        size="lg"
        data-testid="trade-sell"
        icon={<ArrowDownRight aria-hidden="true" />}
        loading={pending === "sell"}
        loadingLabel="Selling…"
        disabled={busy}
        onClick={() => void submit("sell")}
      >
        {`Sell${label}`}
      </Button>
      <div
        id={messageId}
        data-testid="trade-message"
        role={error !== null ? "alert" : undefined}
        title={error ?? undefined}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-xs leading-4 text-down"
      >
        {error !== null && (
          <>
            <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{error}</span>
          </>
        )}
      </div>
    </section>
  );
}
