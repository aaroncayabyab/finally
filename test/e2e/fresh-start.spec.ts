// test/e2e/fresh-start.spec.ts
/**
 * Fresh start (PLAN.md §12): the default watchlist in order, $10,000 cash and total, a live
 * stream with moving prices, empty portfolio panels, a P&L chart with a starting point and an
 * empty chat.
 */
import { expect, test } from "@playwright/test";

import { DEFAULT_WATCHLIST, ID, openApp, resetAccount, rowTickers } from "../support/helpers";

test.describe("fresh start", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await openApp(page);
  });

  test("the watchlist shows the ten default tickers in seed order", async ({ page }) => {
    await expect.poll(() => rowTickers(page)).toEqual(DEFAULT_WATCHLIST);
  });

  test("header cash and total both read $10,000.00", async ({ page }) => {
    await expect(page.getByTestId(ID.cash)).toHaveText("$10,000.00");
    await expect(page.getByTestId(ID.total)).toHaveText("$10,000.00");
  });

  test("the connection pill reads Live", async ({ page }) => {
    const pill = page.getByTestId(ID.conn);
    await expect(pill).toHaveAttribute("data-state", "connected");
    await expect(pill).toHaveText("Live");
  });

  test("the AAPL price changes as the stream ticks", async ({ page }) => {
    const price = page.getByTestId(ID.price("AAPL"));
    await expect(price).toHaveText(/^\$\d/);
    const first = await price.innerText();
    await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);
  });

  test("positions and heatmap show their empty states", async ({ page }) => {
    await expect(page.getByTestId(ID.positions)).toContainText("No positions yet");
    await expect(page.getByTestId(ID.heatmap)).toContainText("Nothing to map yet");
  });

  test("the P&L chart has at least one point", async ({ page }) => {
    const chart = page.getByTestId(ID.pnlChart);
    await expect(chart).toBeVisible();
    await expect
      .poll(async () => Number(await chart.getAttribute("data-points")))
      .toBeGreaterThanOrEqual(1);
  });

  test("the chat starts empty", async ({ page }) => {
    await expect(page.getByTestId(ID.chatEmpty)).toBeVisible();
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(0);
  });

  test("the watchlist API prices all ten default tickers", async ({ request }) => {
    const res = await request.get("/api/watchlist");
    expect(res.status()).toBe(200);
    const body: { tickers: { ticker: string; price: number | null }[] } = await res.json();
    expect(body.tickers.map((t) => t.ticker).sort()).toEqual([...DEFAULT_WATCHLIST].sort());
    for (const item of body.tickers) {
      expect(item.price, `${item.ticker} has no cached price`).not.toBeNull();
    }
  });
});
