// test/e2e/watchlist.spec.ts
/**
 * Watchlist add and remove (PLAN.md §12): a new ticker is priced at once and lands last, a
 * duplicate is a notice, a malformed symbol is an inline error, removal deletes the row, and a
 * held ticker keeps streaming after it leaves the watchlist (PLAN.md §6 "Which Tickers Are Priced").
 */
import { expect, test } from "@playwright/test";

import {
  apiAddTicker,
  apiTrade,
  DEFAULT_WATCHLIST,
  ID,
  openApp,
  resetAccount,
  rowTickers,
} from "../support/helpers";

type WatchlistBody = { tickers: { ticker: string; price: number | null }[] };
type PortfolioBody = { positions: { ticker: string; current_price: number | null }[] };

test.describe("watchlist", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await openApp(page);
  });

  test("adding a lowercase symbol appends it as the last row with a live price", async ({
    page,
  }) => {
    await page.getByTestId(ID.addInput).fill("pypl");
    await page.getByTestId(ID.addSubmit).click();

    await expect(page.getByTestId(ID.row("PYPL"))).toBeVisible();
    await expect.poll(() => rowTickers(page)).toEqual([...DEFAULT_WATCHLIST, "PYPL"]);
    await expect(page.getByTestId(ID.price("PYPL"))).toHaveText(/^\$\d/, { timeout: 10_000 });
  });

  test("adding a ticker already on the list shows a notice and adds nothing", async ({ page }) => {
    await page.getByTestId(ID.addInput).fill("AAPL");
    await page.getByTestId(ID.addSubmit).click();

    await expect(page.getByTestId(ID.addNotice)).toContainText("AAPL");
    await expect(page.getByTestId(ID.addError)).toHaveCount(0);
    expect(await rowTickers(page)).toEqual(DEFAULT_WATCHLIST);
  });

  test("an invalid symbol shows an inline error", async ({ page }) => {
    await page.getByTestId(ID.addInput).fill("123");
    await page.getByTestId(ID.addSubmit).click();

    await expect(page.getByTestId(ID.addError)).toBeVisible();
    expect(await rowTickers(page)).toEqual(DEFAULT_WATCHLIST);
  });

  test("removing a ticker deletes its row and the server forgets it", async ({
    page,
    request,
  }) => {
    await apiAddTicker(request, "PYPL");
    await openApp(page);
    await expect(page.getByTestId(ID.row("PYPL"))).toBeVisible();

    await page.getByTestId(ID.remove("PYPL")).click(); // click hovers the row first
    await expect(page.getByTestId(ID.row("PYPL"))).toHaveCount(0);

    const res = await request.get("/api/watchlist");
    expect(res.status()).toBe(200);
    const body: WatchlistBody = await res.json();
    expect(body.tickers.map((t) => t.ticker)).not.toContain("PYPL");
  });

  test("removing a held ticker keeps its position and its price keeps updating", async ({
    page,
    request,
  }) => {
    await apiTrade(request, "NFLX", "buy", 1);
    await openApp(page);
    await expect(page.getByTestId(ID.position("NFLX"))).toBeVisible();

    await page.getByTestId(ID.remove("NFLX")).click();
    await expect(page.getByTestId(ID.row("NFLX"))).toHaveCount(0);
    await expect(page.getByTestId(ID.position("NFLX"))).toBeVisible();

    const nflxPrice = async (): Promise<number | null> => {
      const res = await request.get("/api/portfolio");
      expect(res.status()).toBe(200);
      const body: PortfolioBody = await res.json();
      return body.positions.find((p) => p.ticker === "NFLX")?.current_price ?? null;
    };
    const first = await nflxPrice();
    expect(first, "NFLX lost its price after leaving the watchlist").not.toBeNull();
    await expect
      .poll(async () => {
        const next = await nflxPrice();
        expect(next).not.toBeNull();
        return next;
      }, { timeout: 10_000 })
      .not.toBe(first);
  });
});
