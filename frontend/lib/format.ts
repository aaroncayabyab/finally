const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const fmtUsd = (v: number | null | undefined) => (v == null ? "—" : usd.format(v));

export const fmtPrice = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtSigned = (v: number | null | undefined) =>
  v == null ? "—" : `${v >= 0 ? "+" : "−"}${usd.format(Math.abs(v))}`;

export const fmtPct = (v: number | null | undefined) =>
  v == null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;

export const fmtQty = (v: number) =>
  v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 4 });

export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-US", { hour12: false });

export const fmtDateTime = (ms: number) =>
  new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** "up" | "down" | "flat" for coloring a signed number. */
export const tone = (v: number | null | undefined) =>
  v == null || Math.abs(v) < 1e-9 ? "flat" : v > 0 ? "up" : "down";
