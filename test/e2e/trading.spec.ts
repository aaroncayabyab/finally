import { test, expect } from '@playwright/test';
import { INITIAL_CASH, T, apiTrade, freshPage, getPortfolio, moneyOf, resetAccount, tid, waitForPrice } from '../helpers';

async function trade(page: import('@playwright/test').Page, ticker: string, qty: string, side: 'buy' | 'sell') {
  await tid(page, T.tradeTicker).fill(ticker);
  await tid(page, T.tradeQuantity).fill(qty);
  await tid(page, side === 'buy' ? T.tradeBuy : T.tradeSell).click();
}

test('buy shares: cash decreases and the position appears', async ({ page, request }) => {
  await freshPage(page, request);
  await trade(page, 'AAPL', '2', 'buy');

  const row = tid(page, T.positionRow('AAPL'));
  await expect(row).toBeVisible();
  await expect(tid(page, T.positionQuantity('AAPL'))).toHaveText(/^\s*2(\.0+)?\s*$/);
  await expect.poll(() => moneyOf(tid(page, T.cash))).toBeLessThan(INITIAL_CASH);

  const p = await getPortfolio(request);
  expect(p.positions).toHaveLength(1);
  expect(p.positions[0].quantity).toBe(2);
  // Header cash matches the server
  await expect.poll(() => moneyOf(tid(page, T.cash))).toBeCloseTo(p.cash_balance, 2);
  // Heatmap shows the new position
  await expect(tid(page, T.heatmapCell('AAPL'))).toBeVisible();
});

test('sell shares: cash increases, position shrinks, then disappears', async ({ page, request }) => {
  await resetAccount(request);
  await waitForPrice(request, 'AAPL');
  expect((await apiTrade(request, 'AAPL', 'buy', 2)).status()).toBe(200);
  await page.goto('/');
  await expect(tid(page, T.positionRow('AAPL'))).toBeVisible();

  const cashBefore = await moneyOf(tid(page, T.cash));
  await trade(page, 'AAPL', '1', 'sell');
  await expect(tid(page, T.positionQuantity('AAPL'))).toHaveText(/^\s*1(\.0+)?\s*$/);
  await expect.poll(() => moneyOf(tid(page, T.cash))).toBeGreaterThan(cashBefore);

  const cashMid = await moneyOf(tid(page, T.cash));
  await trade(page, 'AAPL', '1', 'sell');
  await expect(tid(page, T.positionRow('AAPL'))).toHaveCount(0);
  await expect.poll(() => moneyOf(tid(page, T.cash))).toBeGreaterThan(cashMid);
  expect((await getPortfolio(request)).positions).toEqual([]);
});

test('a rejected trade shows its reason and changes nothing', async ({ page, request }) => {
  await freshPage(page, request);
  await trade(page, 'AAPL', '5', 'sell'); // nothing held
  await expect(tid(page, T.tradeError)).toBeVisible();
  await expect(tid(page, T.tradeError)).not.toBeEmpty();
  await expect(tid(page, T.positionRow('AAPL'))).toHaveCount(0);
  expect((await getPortfolio(request)).cash_balance).toBe(INITIAL_CASH);
});
