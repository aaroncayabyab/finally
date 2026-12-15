// frontend/components/FlashPrice.tsx
// RED skeleton: contract only (implemented in the GREEN step).
"use client";

import { formatPrice } from "@/lib/format";

export type FlashPriceProps = {
  price: number | null | undefined;
  testId?: string;
  className?: string;
};

export function FlashPrice({ price, testId, className }: FlashPriceProps) {
  return (
    <span data-testid={testId} className={className}>
      {formatPrice(price)}
    </span>
  );
}
