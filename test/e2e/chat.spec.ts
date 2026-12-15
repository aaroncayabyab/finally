import { test, expect } from '@playwright/test';
import { T, freshPage, getPortfolio, tid } from '../helpers';

/** Runs against LLM_MOCK=true (PLAN.md §9 mock table). */

async function send(page: import('@playwright/test').Page, text: string) {
  await tid(page, T.chatInput).fill(text);
  await tid(page, T.chatSend).click();
}

test.beforeEach(async ({ page, request }) => {
  await freshPage(page, request);
});

test('failed trade is shown inline with its error, executed trade inline as confirmation, history survives reload', async ({ page, request }) => {
  const panel = tid(page, T.chatPanel);
  await expect(panel).toBeVisible();

  // No AAPL held yet: the mock's sell must fail
  await send(page, 'sell my apple');
  await expect(panel).toContainText('Selling 1 share of AAPL.');
  const failed = tid(page, T.chatAction).first();
  await expect(failed).toBeVisible();
  await expect(failed).toHaveAttribute('data-kind', 'trade');
  await expect(failed).toHaveAttribute('data-status', 'failed');
  await expect(failed).toContainText('AAPL');
  await expect(failed).toContainText(/insufficient|shares|not enough|no position|hold/i);

  // Buy executes
  await send(page, 'buy please');
  await expect(panel).toContainText('Buying 1 share of AAPL.');
  const actions = tid(page, T.chatAction);
  await expect(actions).toHaveCount(2);
  const executed = actions.nth(1);
  await expect(executed).toHaveAttribute('data-status', 'executed');
  await expect(executed).toContainText('AAPL');
  await expect(executed).not.toContainText(/fail/i);

  // The trade reached the portfolio and the UI refreshed
  await expect(tid(page, T.positionRow('AAPL'))).toBeVisible();
  expect((await getPortfolio(request)).positions[0]).toMatchObject({ ticker: 'AAPL', quantity: 1 });

  // History reload
  await page.reload();
  await expect(panel).toContainText('sell my apple');
  await expect(panel).toContainText('Selling 1 share of AAPL.');
  await expect(panel).toContainText('buy please');
  await expect(panel).toContainText('Buying 1 share of AAPL.');
  await expect(tid(page, T.chatAction)).toHaveCount(2);
  await expect(tid(page, T.chatAction).nth(0)).toHaveAttribute('data-status', 'failed');
  await expect(tid(page, T.chatAction).nth(1)).toHaveAttribute('data-status', 'executed');
  await expect(page.locator('[data-testid="chat-message"][data-role="user"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="chat-message"][data-role="assistant"]')).toHaveCount(2);
});

test('shows a loading indicator while waiting for the reply', async ({ page }) => {
  // Slow the POST so the indicator is observable
  await page.route('**/api/chat', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await send(page, 'hello');
  await expect(tid(page, T.chatLoading)).toBeVisible();
  await expect(tid(page, T.chatPanel)).toContainText('This is a mock response.');
  await expect(tid(page, T.chatLoading)).toBeHidden();
});

test('watchlist changes via chat appear in the watchlist', async ({ page }) => {
  await send(page, 'add a fintech name');
  await expect(tid(page, T.chatPanel)).toContainText('Adding PYPL to your watchlist.');
  await expect(tid(page, T.watchlistRow('PYPL'))).toBeVisible();
  const add = tid(page, T.chatAction).first();
  await expect(add).toHaveAttribute('data-kind', 'watchlist');
  await expect(add).toHaveAttribute('data-status', 'executed');

  await send(page, 'remove that one');
  await expect(tid(page, T.chatPanel)).toContainText('Removing PYPL from your watchlist.');
  await expect(tid(page, T.watchlistRow('PYPL'))).toHaveCount(0);
});
