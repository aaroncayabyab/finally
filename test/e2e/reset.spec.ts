// test/e2e/reset.spec.ts
/**
 * Reset (PLAN.md §8 Reset Rules, §12): the button asks first; Cancel keeps everything, Confirm
 * restores $10,000 cash and the default watchlist, clears positions and chat, and leaves one
 * fresh snapshot as the P&L chart's starting point.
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

type HistoryBody = { snapshots: { total_value: number; recorded_at: string }[] };

test.describe("reset", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await apiTrade(request, "AAPL", "buy", 1);
    await apiAddTicker(request, "PYPL");
    await openApp(page);

    // One chat exchange, so there is history for the reset to clear ("hello" matches no keyword).
    await page.getByTestId(ID.chatInput).fill("hello");
    await page.getByTestId(ID.chatSend).click();
    await expect(page.getByTestId(ID.chatMessage).last()).toContainText("This is a mock response.");

    await openApp(page); // reload: the account state now comes from the server alone
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();
    await expect(page.getByTestId(ID.row("PYPL"))).toBeVisible();
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(2);
  });

  test("Cancel closes the dialog and keeps the account", async ({ page }) => {
    await page.getByTestId(ID.reset).click();
    await expect(page.getByTestId(ID.resetDialog)).toBeVisible();

    await page.getByTestId(ID.resetCancel).click();
    await expect(page.getByTestId(ID.resetDialog)).toBeHidden();
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();
    await expect(page.getByTestId(ID.row("PYPL"))).toBeVisible();
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(2);
  });

  test("Confirm restores cash, the default watchlist, no positions and an empty chat", async ({
    page,
    request,
  }) => {
    await page.getByTestId(ID.reset).click();
    await expect(page.getByTestId(ID.resetDialog)).toBeVisible();

    const [res] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/api/portfolio/reset") && r.request().method() === "POST",
      ),
      page.getByTestId(ID.resetConfirm).click(),
    ]);
    expect(res.status()).toBe(200);

    await expect(page.getByTestId(ID.cash)).toHaveText("$10,000.00");
    await expect(page.getByTestId(ID.total)).toHaveText("$10,000.00");
    await expect.poll(() => rowTickers(page)).toEqual(DEFAULT_WATCHLIST);
    await expect(page.getByTestId(ID.positions)).toContainText("No positions yet");
    await expect(page.getByTestId(ID.chatEmpty)).toBeVisible();
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(0);

    const history = await request.get("/api/portfolio/history");
    expect(history.status()).toBe(200);
    const body: HistoryBody = await history.json();
    // Reset records one snapshot; the 60 s recorder may have added a second since.
    expect(body.snapshots.length).toBeGreaterThanOrEqual(1);
    expect(body.snapshots.length).toBeLessThanOrEqual(2);
    expect(body.snapshots[0].total_value).toBe(10_000);
  });
});
