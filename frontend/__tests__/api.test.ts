import { describe, expect, it, vi } from "vitest";
import { api, ApiError } from "@/lib/api";

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );

describe("api client", () => {
  it("posts JSON trades to the same origin", async () => {
    const spy = respond(200, { ticker: "AAPL" });
    await api.trade("AAPL", 1, "buy");
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe("/api/portfolio/trade");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ ticker: "AAPL", quantity: 1, side: "buy" });
  });

  it("throws ApiError with the string detail", async () => {
    respond(400, { detail: "Insufficient cash" });
    await expect(api.trade("AAPL", 1, "buy")).rejects.toMatchObject({ status: 400, detail: "Insufficient cash" });
  });

  it("handles 204 deletes and encodes the ticker", async () => {
    const spy = respond(204, undefined);
    await expect(api.removeTicker("BRK.B")).resolves.toBeUndefined();
    expect(spy.mock.calls[0][0]).toBe("/api/watchlist/BRK.B");
  });

  it("wraps network failures", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fail"));
    await expect(api.getPortfolio()).rejects.toBeInstanceOf(ApiError);
  });
});
