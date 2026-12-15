// frontend/lib/validation.ts
// Client-side input rules, the same as the server's (backend/app/market/tickers.py and the
// trade schema). The server stays authoritative: it re-validates and its 422 detail is shown.

/**
 * 1-5 letters with an optional 1-2 letter class suffix, as `_TICKER_RE` on the server
 * (flagged assumption A1: the UI-SPEC allowed only a one-letter class).
 */
export const TICKER_PATTERN = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/;
export const TICKER_MAX_LENGTH = 8;

export const TICKER_ERROR =
  "Enter 1–5 letters, optionally followed by a class like .B (e.g. BRK.B).";
export const QTY_MISSING_ERROR = "Enter a quantity greater than 0.";
export const QTY_DECIMALS_ERROR = "Use at most 4 decimal places.";

const MAX_DECIMALS = 4;
/** Digits with an optional fraction (`10`, `1.`, `1.5`) or a bare fraction (`.5`). */
const DECIMAL_TEXT = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/;

/** Trim and uppercase, as the server's normalize_ticker does. */
export function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase();
}

/** TICKER_ERROR when the normalized ticker is malformed, else null. */
export function tickerError(raw: string): string | null {
  return TICKER_PATTERN.test(normalizeTicker(raw)) ? null : TICKER_ERROR;
}

/**
 * Parse quantity text. Accepts plain decimals only, so signs, exponents, hex and separators
 * fail. Trailing zeros of the fraction do not count toward the 4-decimal limit (1.50000 is 1.5).
 */
export function parseQuantity(
  raw: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const text = raw.trim();
  const match = DECIMAL_TEXT.exec(text);
  if (!match) return { ok: false, error: QTY_MISSING_ERROR };
  const fraction = (match[2] ?? match[3] ?? "").replace(/0+$/, "");
  if (fraction.length > MAX_DECIMALS) return { ok: false, error: QTY_DECIMALS_ERROR };
  const value = Number(text);
  if (!(value > 0)) return { ok: false, error: QTY_MISSING_ERROR };
  return { ok: true, value };
}
