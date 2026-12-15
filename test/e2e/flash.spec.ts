import { test, expect } from '@playwright/test';
import { controlStream, resetAccount } from '../helpers';

/**
 * Deterministic flash checks with a fake stream (the live simulator changes AAPL almost every tick,
 * so its flash rarely has time to clear).
 */
test('flash up on a rise, clears, no flash on an unchanged price, flash down on a fall', async ({ page, request }) => {
  await resetAccount(request);
  const stream = await controlStream(page);
  await page.goto('/');
  const cell = page.getByTestId('price-AAPL');

  stream.send([{ ticker: 'AAPL', price: 100 }]);
  await expect(cell).toHaveText('100.00');
  await expect(cell).toHaveAttribute('data-flash', 'none'); // first price: nothing to compare with

  stream.send([{ ticker: 'AAPL', price: 101, previous_price: 100 }]);
  await expect(cell).toHaveText('101.00');
  await expect(cell).toHaveAttribute('data-flash', 'up');
  await expect(cell).toHaveClass(/flash-up/);
  // Fades: cleared within ~1s
  await expect(cell).toHaveAttribute('data-flash', 'none', { timeout: 1_500 });
  await expect(cell).not.toHaveClass(/flash-/);

  // Same price again: no flash
  stream.send([{ ticker: 'AAPL', price: 101, previous_price: 101 }]);
  await expect.poll(() => stream.requests, { timeout: 5_000 }).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(300);
  await expect(cell).toHaveAttribute('data-flash', 'none');

  stream.send([{ ticker: 'AAPL', price: 99.5, previous_price: 101 }]);
  await expect(cell).toHaveText('99.50');
  await expect(cell).toHaveAttribute('data-flash', 'down');
  await expect(cell).toHaveClass(/flash-down/);
});
