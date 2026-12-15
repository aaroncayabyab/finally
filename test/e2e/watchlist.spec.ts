import { test, expect } from '@playwright/test';
import { T, freshPage, tid } from '../helpers';

test.beforeEach(async ({ page, request }) => {
  await freshPage(page, request);
});

test('add a ticker, see it priced, then remove it', async ({ page, request }) => {
  await tid(page, T.watchlistAddInput).fill('pypl');
  await tid(page, T.watchlistAddButton).click();

  const row = tid(page, T.watchlistRow('PYPL'));
  await expect(row).toBeVisible();
  await expect(tid(page, T.watchlistPrice('PYPL'))).toHaveText(/\d+\.\d{2}/);
  let wl = await (await request.get('/api/watchlist')).json();
  expect(wl.tickers.map((t: { ticker: string }) => t.ticker)).toContain('PYPL');

  await row.hover();
  await tid(page, T.watchlistRemove('PYPL')).click();
  await expect(row).toHaveCount(0);
  wl = await (await request.get('/api/watchlist')).json();
  expect(wl.tickers.map((t: { ticker: string }) => t.ticker)).not.toContain('PYPL');
});

test('remove a default ticker', async ({ page }) => {
  const row = tid(page, T.watchlistRow('NFLX'));
  await row.hover();
  await tid(page, T.watchlistRemove('NFLX')).click();
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(tid(page, T.watchlistRow('AAPL'))).toBeVisible();
  await expect(tid(page, T.watchlistRow('NFLX'))).toHaveCount(0);
});

test('an invalid ticker is rejected and not added', async ({ page }) => {
  await tid(page, T.watchlistAddInput).fill('TOOLONG');
  await tid(page, T.watchlistAddButton).click();
  await expect(tid(page, T.watchlistError)).toBeVisible();
  await expect(tid(page, T.watchlistRow('TOOLONG'))).toHaveCount(0);
  await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(10);
});
