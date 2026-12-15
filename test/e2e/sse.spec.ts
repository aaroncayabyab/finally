import { test, expect } from '@playwright/test';
import { T, connectionState, controlStream, expectConnected, resetAccount, tid } from '../helpers';

const STREAM = '**/api/stream/prices';

test.beforeEach(async ({ request }) => {
  await resetAccount(request);
});

test('indicator shows not-connected while the stream is unreachable, then recovers', async ({ page }) => {
  // Fail every stream request from the start
  await page.route(STREAM, (route) => route.abort('failed'));
  await page.goto('/');
  await expect(tid(page, T.watchlistRow('AAPL'))).toBeVisible();
  await expect.poll(() => connectionState(page), { timeout: 15_000 }).toMatch(/reconnecting|disconnected/);

  // Let it through: EventSource (or the app's own retry) must reconnect without a reload
  await page.unroute(STREAM);
  await expectConnected(page, 30_000);

  // And prices flow again
  const price = tid(page, T.watchlistPrice('AAPL'));
  await expect(price).toHaveText(/\d+\.\d{2}/);
  const first = await price.innerText();
  await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);
});

test('mid-session drop: indicator degrades, then reconnects and live prices resume', async ({ page }) => {
  // The first connection succeeds and delivers one event, then the server side goes away.
  const stream = await controlStream(page);
  await page.goto('/');
  stream.send([{ ticker: 'AAPL', price: 123.45 }]);
  const price = tid(page, T.watchlistPrice('AAPL'));
  await expect(price).toHaveText('123.45'); // connection was up mid-session

  // Every reconnect attempt now hangs (no further sends): the client must notice the drop
  await expect.poll(() => connectionState(page), { timeout: 15_000 }).toMatch(/reconnecting|disconnected/);
  await expect.poll(() => stream.requests, { timeout: 10_000 }).toBeGreaterThanOrEqual(2); // it is retrying

  // Server is back: the next attempt reaches the real stream, without a page reload
  await stream.release();
  await expectConnected(page, 30_000);
  await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe('123.45');
  const first = await price.innerText();
  await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);
});
