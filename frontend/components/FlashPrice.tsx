// frontend/components/FlashPrice.tsx
// A live price cell that flashes green or red when its displayed price changes (MKT-02,
// 02-UI-SPEC "Motion: Flash mechanics", RESEARCH Pattern 3). It never flashes on first paint,
// on the baseline event after a (re)connect (the epoch changes with it), on a raw change that
// rounds to the same string, or while the stream is not connected. The skeleton lasts until the
// stream delivers an event, even an empty one (review WR-03).
"use client";

import { useLayoutEffect, useRef } from "react";

import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { formatPrice } from "@/lib/format";
import { useConnStatus, useEpoch, useStreamReceived } from "@/lib/market/marketStore";

const FLASH_UP = "flash-up";
const FLASH_DOWN = "flash-down";

export type FlashPriceProps = {
  price: number | null | undefined;
  testId?: string;
  className?: string;
};

/** What the cell last showed: its text, the number behind it and the stream epoch it was in. */
type Seen = { text: string | null; value: number | null; epoch: number };

export function FlashPrice({ price, testId, className }: FlashPriceProps) {
  const streaming = useStreamReceived();
  const epoch = useEpoch();
  const status = useConnStatus();
  const text = formatPrice(price);
  const hasPrice = price != null && Number.isFinite(price);
  const value = hasPrice ? price : null;

  const el = useRef<HTMLSpanElement>(null);
  const seen = useRef<Seen>({ text: null, value: null, epoch });

  // Compare and restart in a layout effect so the class lands before paint. No React state:
  // the flash is a DOM class toggled imperatively, which also keeps the lint rules happy.
  useLayoutEffect(() => {
    const prev = seen.current;
    seen.current = { text: value === null ? null : text, value, epoch };
    const node = el.current;
    if (node === null || value === null) return;
    if (prev.text === null || prev.value === null) return; // first price shown: no flash
    if (prev.epoch !== epoch) return; // baseline after a (re)connect, not a tick
    if (status !== "connected") return; // flashes pause while reconnecting or offline
    if (prev.text === text) return; // same displayed price
    // Rounding is monotonic, so the raw comparison always agrees with the displayed strings.
    const cls = value > prev.value ? FLASH_UP : FLASH_DOWN;
    node.classList.remove(FLASH_UP, FLASH_DOWN);
    void node.offsetWidth; // reflow, so re-adding the class restarts the keyframes
    node.classList.add(cls);
  }, [text, value, epoch, status]);

  // The flash ends with its animation, never a timer that could cut a newer flash short.
  useLayoutEffect(() => {
    const node = el.current;
    if (node === null) return;
    const clear = () => node.classList.remove(FLASH_UP, FLASH_DOWN);
    node.addEventListener("animationend", clear);
    return () => node.removeEventListener("animationend", clear);
  }, [streaming]);

  if (!streaming) return <Skeleton className="h-3.5 w-16" />;

  return (
    <span
      ref={el}
      data-testid={testId}
      className={cn(
        "rounded-sm tabular-nums",
        status !== "connected" && "opacity-60",
        className,
      )}
    >
      {text}
    </span>
  );
}
