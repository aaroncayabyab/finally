// frontend/lib/format.test.ts
// Shared formatter rules (02-UI-SPEC "Number and text formats"; RESEARCH Pitfall 7).
import { describe, expect, it } from "vitest";

import { cn } from "./cn";
import {
  DASH,
  directionGlyph,
  formatAxisTime,
  formatChatTime,
  formatMoney,
  formatPrice,
  formatQty,
  formatSignedMoney,
  formatSignedPct,
  formatTime,
  signOf,
  withGlyph,
} from "./format";

const MINUS = "−";

describe("formatMoney", () => {
  it("formats a total with grouping and 2 decimals", () => {
    expect(formatMoney(10025)).toBe("$10,025.00");
  });

  it("never compacts large values", () => {
    expect(formatMoney(1234567.89)).toBe("$1,234,567.89");
  });
});

describe("formatSignedMoney", () => {
  it("puts + before the currency symbol for gains", () => {
    expect(formatSignedMoney(25)).toBe("+$25.00");
  });

  it("puts U+2212 before the currency symbol for losses", () => {
    expect(formatSignedMoney(-12.4)).toBe(`${MINUS}$12.40`);
  });

  it("shows zero with no sign", () => {
    expect(formatSignedMoney(0)).toBe("$0.00");
  });

  it("shows a value that rounds to zero with no sign", () => {
    expect(formatSignedMoney(-0.004)).toBe("$0.00");
    expect(formatSignedMoney(0.004)).toBe("$0.00");
  });
});

describe("formatSignedPct", () => {
  it("signs positive and negative percents", () => {
    expect(formatSignedPct(1.32)).toBe("+1.32%");
    expect(formatSignedPct(-0.45)).toBe(`${MINUS}0.45%`);
  });

  it("shows zero with no sign", () => {
    expect(formatSignedPct(0)).toBe("0.00%");
  });

  it("never shows a signed zero for values that round to zero", () => {
    expect(formatSignedPct(0.004)).toBe("0.00%");
    expect(formatSignedPct(-0.004)).toBe("0.00%");
    expect(signOf(0.004)).toBe("flat");
    expect(signOf(-0.004)).toBe("flat");
  });

  it("decides the sign from the same rounding as the digits", () => {
    expect(formatSignedPct(0.006)).toBe("+0.01%");
    expect(signOf(0.006)).toBe("up");
    expect(formatSignedPct(-0.006)).toBe(`${MINUS}0.01%`);
    expect(signOf(-0.006)).toBe("down");
  });
});

describe("signOf and glyphs", () => {
  it("reports flat for missing values", () => {
    expect(signOf(null)).toBe("flat");
    expect(signOf(undefined)).toBe("flat");
    expect(signOf(Number.NaN)).toBe("flat");
  });

  it("honours a custom decimal count", () => {
    expect(signOf(0.00004, 4)).toBe("flat");
    expect(signOf(0.00006, 4)).toBe("up");
  });

  it("maps signs to glyphs", () => {
    expect(directionGlyph("up")).toBe("▲");
    expect(directionGlyph("down")).toBe("▼");
    expect(directionGlyph("flat")).toBe("");
  });

  it("prefixes the glyph and a space, leaving flat text unchanged", () => {
    expect(withGlyph("+1.32%", "up")).toBe("▲ +1.32%");
    expect(withGlyph(`${MINUS}0.45%`, "down")).toBe(`▼ ${MINUS}0.45%`);
    expect(withGlyph("0.00%", "flat")).toBe("0.00%");
  });
});

describe("formatPrice", () => {
  it("switches between 4 and 2 decimals exactly at $1", () => {
    expect(formatPrice(0.99)).toBe("$0.9900");
    expect(formatPrice(1)).toBe("$1.00");
  });

  it("groups thousands", () => {
    expect(formatPrice(1234.56)).toBe("$1,234.56");
  });
});

describe("formatQty", () => {
  it("trims trailing zeros and keeps up to 4 decimals", () => {
    expect(formatQty(10)).toBe("10");
    expect(formatQty(0.5)).toBe("0.5");
    expect(formatQty(1.2345)).toBe("1.2345");
    expect(formatQty(0.0001)).toBe("0.0001");
  });
});

describe("missing values", () => {
  const formatters: Array<[string, (v: number | null | undefined) => string]> = [
    ["formatPrice", formatPrice],
    ["formatMoney", formatMoney],
    ["formatSignedMoney", formatSignedMoney],
    ["formatSignedPct", formatSignedPct],
    ["formatQty", formatQty],
    ["formatTime", formatTime],
    ["formatAxisTime", (v) => formatAxisTime(v, 1000)],
  ];

  it.each(formatters)("%s returns the em dash for null, undefined, NaN and Infinity", (_, fn) => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(fn(v)).toBe(DASH);
    }
  });
});

describe("time formats (TZ=UTC)", () => {
  const t = Date.UTC(2026, 11, 15, 14, 32, 5);

  it("formats chart time as 24 h HH:mm:ss", () => {
    expect(formatTime(t)).toBe("14:32:05");
    expect(formatTime(Date.UTC(2026, 11, 15, 0, 0, 0))).toBe("00:00:00");
  });

  it("uses HH:mm below a 24 h span and MMM d at exactly 24 h", () => {
    expect(formatAxisTime(t, 86_399_999)).toBe("14:32");
    expect(formatAxisTime(t, 86_400_000)).toBe("Dec 15");
  });
});

describe("formatChatTime (TZ=UTC)", () => {
  const now = Date.UTC(2026, 11, 15, 18, 0, 0);

  it("shows HH:mm for a message from today", () => {
    expect(formatChatTime("2026-12-15T14:32:00Z", now)).toBe("14:32");
  });

  it("shows MMM d, HH:mm for a message from an earlier day", () => {
    expect(formatChatTime("2026-12-14T09:05:00Z", now)).toBe("Dec 14, 09:05");
  });

  it("splits days at local midnight", () => {
    expect(formatChatTime("2026-12-15T00:00:00Z", now)).toBe("00:00");
    expect(formatChatTime("2026-12-14T23:59:00Z", now)).toBe("Dec 14, 23:59");
  });

  it("shows the date for the same calendar day of another year", () => {
    expect(formatChatTime("2025-12-15T14:32:00Z", now)).toBe("Dec 15, 14:32");
  });

  it("returns the em dash for an unparseable time", () => {
    expect(formatChatTime("not a time", now)).toBe(DASH);
    expect(formatChatTime("", now)).toBe(DASH);
  });
});

describe("cn", () => {
  it("lets the later conflicting class win", () => {
    expect(cn("px-2", "px-3")).toBe("px-3");
  });

  it("keeps a font size and a text color together", () => {
    expect(cn("text-sm", "text-ink")).toBe("text-sm text-ink");
  });
});
