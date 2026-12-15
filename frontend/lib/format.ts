// frontend/lib/format.ts
// Shared number formatters (02-UI-SPEC "Number and text formats"), one cached Intl instance each.

export const DASH = "—";

const usd2 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usd4 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

/** A price in dollars: 2 decimals from $1 up, 4 below $1, and a dash when there is none. */
export function formatPrice(p: number | null | undefined): string {
  if (p == null) return DASH;
  return (p >= 1 ? usd2 : usd4).format(p);
}
