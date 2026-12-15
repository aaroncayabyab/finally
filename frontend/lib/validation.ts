// frontend/lib/validation.ts
// Skeleton for the RED step: contract names with no behavior yet.
export const TICKER_PATTERN = /$^/;
export const TICKER_MAX_LENGTH = 0;
export const TICKER_ERROR = "";
export const QTY_MISSING_ERROR = "";
export const QTY_DECIMALS_ERROR = "";

export function normalizeTicker(raw: string): string {
  return raw;
}

export function tickerError(raw: string): string | null {
  void raw;
  return "not implemented";
}

export function parseQuantity(
  raw: string,
): { ok: true; value: number } | { ok: false; error: string } {
  void raw;
  return { ok: false, error: "not implemented" };
}
