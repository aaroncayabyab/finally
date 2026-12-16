// test/e2e/trading.spec.ts
/**
 * Buying and selling through the trade bar (PLAN.md §12). Cash is checked against the server's
 * own trade response, never derived from two reads of moving prices (RESEARCH Pitfall 10).
 * Rejections show the server's reason inline and leave cash untouched (PLAN.md §8 Trade Rules).
 */
import { expect, type Page, test } from "@playwright/test";

import { apiTrade, ID, openApp, resetAccount, usd } from "../support/helpers";

type TradeBody = {
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  executed_at: string;
  cash_balance: number;
};
type PortfolioBody = { positions: { ticker: string; quantity: number }[] };

/**
 * Fill the trade bar, click Buy or Sell and return the POST /api/portfolio/trade response. The
 * page.waitForResponse listener starts before the click, so a fast reply cannot be missed.
 */
async function uiTrade(page: Page, ticker: string, side: "buy" | "sell", quantity: string) {
  await page.getByTestId(ID.tradeTicker).fill(ticker);
  await page.getByTestId(ID.tradeQty).fill(quantity);
  const [res] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/api/portfolio/trade") && r.request().method() === "POST",
    ),
    page.getByTestId(side === "buy" ? ID.buy : ID.sell).click(),
  ]);
  return res;
}

test.describe("trading", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await openApp(page);
  });

  test("buying lowers cash by exactly the fill and opens a position", async ({ page }) => {
    const res = await uiTrade(page, "AAPL", "buy", "2");
    expect(res.status()).toBe(200);
    const trade: TradeBody = await res.json();
    expect(trade.ticker).toBe("AAPL");
    expect(trade.side).toBe("buy");
    expect(trade.quantity).toBe(2);
    expect(trade.cash_balance).toBeCloseTo(10_000 - 2 * trade.price, 2);

    await expect(page.getByTestId(ID.cash)).toHaveText(usd(trade.cash_balance));
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();
    await expect(page.getByTestId(ID.tile("AAPL"))).toBeVisible();
    await expect(page.getByTestId(ID.tradeMsg)).toHaveText("");
  });

  test("selling part keeps the position, selling the rest removes it", async ({
    page,
    request,
  }) => {
    await apiTrade(request, "AAPL", "buy", 2);
    await openApp(page);
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();

    const first = await uiTrade(page, "AAPL", "sell", "1");
    expect(first.status()).toBe(200);
    const partial: TradeBody = await first.json();
    await expect(page.getByTestId(ID.cash)).toHaveText(usd(partial.cash_balance));

    const res = await request.get("/api/portfolio");
    const body: PortfolioBody = await res.json();
    expect(body.positions.find((p) => p.ticker === "AAPL")?.quantity).toBe(1);
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();

    const second = await uiTrade(page, "AAPL", "sell", "1");
    expect(second.status()).toBe(200);
    const closing: TradeBody = await second.json();
    await expect(page.getByTestId(ID.cash)).toHaveText(usd(closing.cash_balance));
    await expect(page.getByTestId(ID.position("AAPL"))).toHaveCount(0);
    await expect(page.getByTestId(ID.tile("AAPL"))).toHaveCount(0);
    await expect(page.getByTestId(ID.positions)).toContainText("No positions yet");
  });

  test("selling a ticker you do not hold shows Insufficient shares and keeps cash", async ({
    page,
  }) => {
    const res = await uiTrade(page, "TSLA", "sell", "1");
    expect(res.status()).toBe(400);

    await expect(page.getByTestId(ID.tradeMsg)).toContainText("Insufficient shares");
    await expect(page.getByTestId(ID.cash)).toHaveText("$10,000.00");
    await expect(page.getByTestId(ID.position("TSLA"))).toHaveCount(0);
  });

  test("buying beyond your cash shows Insufficient cash and keeps cash", async ({ page }) => {
    const res = await uiTrade(page, "AAPL", "buy", "100000");
    expect(res.status()).toBe(400);

    await expect(page.getByTestId(ID.tradeMsg)).toContainText("Insufficient cash");
    await expect(page.getByTestId(ID.cash)).toHaveText("$10,000.00");
    await expect(page.getByTestId(ID.position("AAPL"))).toHaveCount(0);
  });
});
