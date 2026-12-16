// frontend/lib/format.ts
// Shared number and time formatters (02-UI-SPEC "Number and text formats"), one cached Intl
// instance each. Values arrive already rounded by the server or lib/portfolio/derive.ts, so the
// only arithmetic here is display rounding, and the sign, glyph and color always come from that
// same rounding (RESEARCH Pitfall 7: never "−0.00%").

export const DASH = "—";

/** U+2212, the typographic minus used in every signed value. */
const MINUS = "−";

export type Sign = "up" | "down" | "flat";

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

const pct2 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const qty4 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});

const clock = new Intl.DateTimeFormat("en-US", {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const axisClock = new Intl.DateTimeFormat("en-US", {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

const axisDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

const chatDateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

const DAY_MS = 86_400_000;

function isMissing(v: number | null | undefined): v is null | undefined {
  return v == null || !Number.isFinite(v);
}

/** "up", "down" or "flat", judged after rounding to `decimals` places so it matches the digits. */
export function signOf(value: number | null | undefined, decimals = 2): Sign {
  if (isMissing(value)) return "flat";
  if (Number(Math.abs(value).toFixed(decimals)) === 0) return "flat";
  return value > 0 ? "up" : "down";
}

export function directionGlyph(sign: Sign): "▲" | "▼" | "" {
  if (sign === "up") return "▲";
  if (sign === "down") return "▼";
  return "";
}

/** Prefix "▲ " or "▼ " to an already formatted signed value; flat text is returned unchanged. */
export function withGlyph(text: string, sign: Sign): string {
  const glyph = directionGlyph(sign);
  return glyph ? `${glyph} ${text}` : text;
}

function signPrefix(sign: Sign): string {
  if (sign === "up") return "+";
  if (sign === "down") return MINUS;
  return "";
}

/** A price in dollars: 2 decimals from $1 up, 4 below $1, and a dash when there is none. */
export function formatPrice(p: number | null | undefined): string {
  if (isMissing(p)) return DASH;
  return (p >= 1 ? usd2 : usd4).format(p);
}

/** A money amount (total, cash, market value) with 2 decimals and full grouping, never compact. */
export function formatMoney(v: number | null | undefined): string {
  if (isMissing(v)) return DASH;
  const sign = signOf(v);
  return (sign === "down" ? MINUS : "") + usd2.format(Math.abs(v));
}

/** Signed money in the fixed order sign, currency symbol, digits: "+$25.00", "−$12.40", "$0.00". */
export function formatSignedMoney(v: number | null | undefined): string {
  if (isMissing(v)) return DASH;
  return signPrefix(signOf(v)) + usd2.format(Math.abs(v));
}

/** Signed percent with 2 decimals: "+1.32%", "−0.45%", "0.00%". */
export function formatSignedPct(v: number | null | undefined): string {
  if (isMissing(v)) return DASH;
  return `${signPrefix(signOf(v))}${pct2.format(Math.abs(v))}%`;
}

/** A share quantity with up to 4 decimals and trailing zeros trimmed: "10", "0.5", "1.2345". */
export function formatQty(v: number | null | undefined): string {
  if (isMissing(v)) return DASH;
  return qty4.format(v);
}

/** Local 24 h clock time for chart tooltips: "14:32:05". */
export function formatTime(ms: number | null | undefined): string {
  if (isMissing(ms)) return DASH;
  return clock.format(ms);
}

/** P&L chart axis tick: "HH:mm" while the plotted span is under 24 h, otherwise "MMM d". */
export function formatAxisTime(ms: number | null | undefined, spanMs: number): string {
  if (isMissing(ms)) return DASH;
  return spanMs < DAY_MS ? axisClock.format(ms) : axisDate.format(ms);
}

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * Chat message time (03-UI-SPEC "Message list"): "14:32" for a message from the local day of
 * `now`, otherwise "Dec 14, 09:05". `now` comes from the chat store, never from render.
 */
export function formatChatTime(iso: string, now: number): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return DASH;
  const at = new Date(ms);
  return sameLocalDay(at, new Date(now)) ? axisClock.format(at) : chatDateTime.format(at);
}
