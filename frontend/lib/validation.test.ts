// frontend/lib/validation.test.ts
// Client validation mirrors the server rules (backend/app/market/tickers.py, schemas.py).
import { describe, expect, it } from "vitest";

import {
  normalizeTicker,
  parseQuantity,
  QTY_DECIMALS_ERROR,
  QTY_MISSING_ERROR,
  TICKER_ERROR,
  TICKER_MAX_LENGTH,
  TICKER_PATTERN,
  tickerError,
} from "./validation";

describe("ticker validation", () => {
  it("normalizes by trimming and uppercasing", () => {
    expect(normalizeTicker(" brk.b ")).toBe("BRK.B");
    expect(normalizeTicker("aapl")).toBe("AAPL");
  });

  it.each(["A", "AAPL", "GOOGL", "BRK.B", "BF.AB", " aapl ", "brk.b"])("accepts %j", (raw) => {
    expect(tickerError(raw)).toBeNull();
  });

  it.each(["", "   ", "AAPLXX", "BRK.", "BRK.ABC", "12", "AA-P", ".B", "A1"])("rejects %j", (raw) => {
    expect(tickerError(raw)).toBe(TICKER_ERROR);
  });

  it("uses the server's pattern and an 8-character limit (assumption A1)", () => {
    expect(TICKER_PATTERN.test("BRK.AB")).toBe(true);
    expect(TICKER_PATTERN.test("brk.b")).toBe(false); // pattern runs on the normalized value
    expect(TICKER_MAX_LENGTH).toBe(8);
  });

  it("carries the UI-SPEC copy", () => {
    expect(TICKER_ERROR).toBe(
      "Enter 1–5 letters, optionally followed by a class like .B (e.g. BRK.B).",
    );
    expect(QTY_MISSING_ERROR).toBe("Enter a quantity greater than 0.");
    expect(QTY_DECIMALS_ERROR).toBe("Use at most 4 decimal places.");
  });
});

describe("parseQuantity", () => {
  it.each([
    ["10", 10],
    ["0.5", 0.5],
    [".5", 0.5],
    ["1.", 1],
    ["1.2345", 1.2345],
    ["1.50000", 1.5],
    [" 3 ", 3],
  ])("accepts %j as %d", (raw, value) => {
    expect(parseQuantity(raw)).toEqual({ ok: true, value });
  });

  it.each(["", "   ", "0", "0.0000", "-1", "+1", "abc", "1e3", "0x10", "1,5", "1.2.3", "."])(
    "rejects %j as missing",
    (raw) => {
      expect(parseQuantity(raw)).toEqual({ ok: false, error: QTY_MISSING_ERROR });
    },
  );

  it("rejects more than 4 decimal places", () => {
    expect(parseQuantity("1.23456")).toEqual({ ok: false, error: QTY_DECIMALS_ERROR });
    expect(parseQuantity("0.00001")).toEqual({ ok: false, error: QTY_DECIMALS_ERROR });
  });
});
