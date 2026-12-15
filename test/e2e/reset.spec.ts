import { test, expect } from '@playwright/test';
import { DEFAULT_TICKERS, INITIAL_CASH, T, apiTrade, moneyOf, resetAccount, tid, waitForPrice } from '../helpers';

test('reset restores $10k, the default watchlist and clears positions and chat', async ({ page, request }) => {
  await resetAccount(request);
  await waitForPrice(request, 'AAPL');
  expect((await apiTrade(request, 'AAPL', 'buy', 3)).status()).toBe(200);
  expect((await request.post('/api/watchlist', { data: { ticker: 'PYPL' } })).status()).toBe(200);
  expect((await request.delete('/api/watchlist/NFLX')).status()).toBe(204);
  expect((await request.post('/api/chat', { data: { message: 'hello' } })).status()).toBe(200);

  await page.goto('/');
  await expect(tid(page, T.positionRow('AAPL'))).toBeVisible();
  await expect(tid(page, T.watchlistRow('PYPL'))).toBeVisible();
  await expect.poll(() => moneyOf(tid(page, T.cash))).toBeLessThan(INITIAL_CASH);

  // Reset asks for confirmation in an in-page dialog
  await tid(page, T.reset).click();
  await expect(page.getByTestId('reset-dialog')).toBeVisible();
  await tid(page, T.resetConfirm).click();
  await expect(page.getByTestId('reset-dialog')).toHaveCount(0);

  await expect.poll(() => moneyOf(tid(page, T.cash))).toBe(INITIAL_CASH);
  await expect(tid(page, T.positionRow('AAPL'))).toHaveCount(0);
  await expect(tid(page, T.watchlistRow('PYPL'))).toHaveCount(0);
  for (const t of DEFAULT_TICKERS) await expect(tid(page, T.watchlistRow(t))).toBeVisible();
  await expect(tid(page, T.chatPanel)).not.toContainText('This is a mock response.');
  await expect(page.getByTestId('chat-empty')).toBeVisible();

  const p = await (await request.get('/api/portfolio')).json();
  expect(p.cash_balance).toBe(INITIAL_CASH);
  expect(p.positions).toEqual([]);
});

test('dismissing the reset confirmation keeps the data', async ({ page, request }) => {
  await resetAccount(request);
  await waitForPrice(request, 'AAPL');
  expect((await apiTrade(request, 'AAPL', 'buy', 1)).status()).toBe(200);
  await page.goto('/');
  await expect(tid(page, T.positionRow('AAPL'))).toBeVisible();

  await tid(page, T.reset).click();
  await expect(page.getByTestId('reset-dialog')).toBeVisible();
  await tid(page, T.resetCancel).click();
  await expect(page.getByTestId('reset-dialog')).toHaveCount(0);

  await expect(tid(page, T.positionRow('AAPL'))).toBeVisible();
  const p = await (await request.get('/api/portfolio')).json();
  expect(p.positions).toHaveLength(1);
});
