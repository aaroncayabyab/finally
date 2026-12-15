import { test, expect } from '@playwright/test';
import { DEFAULT_TICKERS, INITIAL_CASH, T, freshPage, moneyOf, tid } from '../helpers';

test.beforeEach(async ({ page, request }) => {
  await freshPage(page, request);
});

test('shows the 10 default tickers, $10,000 cash and a live connection', async ({ page }) => {
  for (const t of DEFAULT_TICKERS) {
    await expect(tid(page, T.watchlistRow(t))).toBeVisible();
  }
  await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(DEFAULT_TICKERS.length);

  await expect.poll(() => moneyOf(tid(page, T.cash))).toBe(INITIAL_CASH);
  // No positions, so total value equals cash
  await expect.poll(() => moneyOf(tid(page, T.totalValue))).toBeCloseTo(INITIAL_CASH, 2);
});

test('prices stream and change in the watchlist', async ({ page }) => {
  const priceCells = DEFAULT_TICKERS.map((t) => tid(page, T.watchlistPrice(t)));
  // Every ticker gets a numeric price
  for (const cell of priceCells) {
    await expect(cell).toHaveText(/\d+\.\d{2}/);
  }
  const before = await Promise.all(priceCells.map((c) => c.innerText()));
  // Within a few ticks, at least one price must differ
  await expect
    .poll(async () => {
      const now = await Promise.all(priceCells.map((c) => c.innerText()));
      return now.some((v, i) => v !== before[i]);
    }, { timeout: 10_000 })
    .toBe(true);
});

test('price flashes up on a live change in the real stream', async ({ page }) => {
  const cells = page.locator('[data-testid^="price-"]');
  await expect
    .poll(
      () =>
        cells.evaluateAll((els) =>
          els.some((e) => ['up', 'down'].includes(e.getAttribute('data-flash') ?? '') && /flash-(up|down)/.test(e.className)),
        ),
      { timeout: 10_000, intervals: [50] },
    )
    .toBe(true);
});

test('clicking a ticker selects it in the main chart', async ({ page }) => {
  await tid(page, T.watchlistRow('MSFT')).click();
  await expect(tid(page, T.mainChartTicker)).toHaveText('MSFT');
  await expect(tid(page, T.watchlistRow('MSFT'))).toHaveAttribute('data-selected', 'true');
  await expect(tid(page, T.watchlistRow('AAPL'))).not.toHaveAttribute('data-selected', 'true');
  // The chart draws a line from the accumulated prices
  await expect(tid(page, T.mainChart).locator('svg path').first()).toBeVisible();
});
