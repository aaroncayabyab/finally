import { APIRequestContext, Page, expect, Locator } from '@playwright/test';

export const DEFAULT_TICKERS = ['AAPL', 'GOOGL', 'MSFT', 'AMZN', 'TSLA', 'NVDA', 'META', 'JPM', 'V', 'NFLX'];
export const INITIAL_CASH = 10_000;

/**
 * Selectors from frontend/TESTIDS.md. Kept in one place so a TESTIDS change is a one-file edit.
 * Per-ticker ids are functions.
 */
export const T = {
  // Header
  totalValue: 'header-total-value',
  cash: 'header-cash',
  connection: 'connection-status',
  reset: 'reset-button',
  resetConfirm: 'reset-confirm',
  resetCancel: 'reset-cancel',
  // Watchlist
  watchlist: 'watchlist',
  watchlistRow: (t: string) => `watchlist-row-${t}`,
  watchlistPrice: (t: string) => `price-${t}`,
  watchlistError: 'watchlist-error',
  watchlistRemove: (t: string) => `watchlist-remove-${t}`,
  watchlistAddInput: 'watchlist-add-input',
  watchlistAddButton: 'watchlist-add-button',
  // Main chart
  mainChart: 'main-chart',
  mainChartTicker: 'main-chart-ticker',
  // Trade bar
  tradeTicker: 'trade-ticker',
  tradeQuantity: 'trade-quantity',
  tradeBuy: 'trade-buy',
  tradeSell: 'trade-sell',
  tradeError: 'trade-error',
  tradeSuccess: 'trade-success',
  // Portfolio
  positionsTable: 'positions-table',
  positionRow: (t: string) => `position-row-${t}`,
  positionQuantity: (t: string) => `position-qty-${t}`,
  positionsEmpty: 'positions-empty',
  heatmap: 'heatmap',
  heatmapCell: (t: string) => `heatmap-tile-${t}`,
  heatmapEmpty: 'heatmap-empty',
  pnlChart: 'pnl-chart',
  pnlChartBody: 'pnl-chart-body',
  // Chat
  chatPanel: 'chat-panel',
  chatInput: 'chat-input',
  chatSend: 'chat-send',
  chatLoading: 'chat-loading',
  chatMessage: 'chat-message',
  chatError: 'chat-error',
  chatAction: 'chat-action',
} as const;

export const tid = (page: Page, id: string): Locator => page.getByTestId(id);

/** Parse "$10,000.00", "10000", "-$12.30", "(12.30)" etc. into a number. */
export function parseMoney(text: string | null): number {
  if (text == null) throw new Error('parseMoney: null text');
  const negative = /^\s*[-−(]/.test(text) || /-\$/.test(text);
  const digits = text.replace(/[^0-9.]/g, '');
  if (!digits) throw new Error(`parseMoney: no number in "${text}"`);
  const n = parseFloat(digits);
  return negative ? -n : n;
}

export async function moneyOf(locator: Locator): Promise<number> {
  return parseMoney(await locator.innerText());
}

/** Restore the seeded state through the API. Called at the start of every test. */
export async function resetAccount(request: APIRequestContext): Promise<void> {
  const res = await request.post('/api/portfolio/reset');
  expect(res.status(), `reset failed: ${await res.text()}`).toBe(200);
}

/** Wait until the backend has a cached price for the ticker (the simulator prices new tickers at once). */
export async function waitForPrice(request: APIRequestContext, ticker: string): Promise<number> {
  let price: number | null = null;
  await expect
    .poll(
      async () => {
        const res = await request.get('/api/watchlist');
        const body = await res.json();
        const item = body.tickers.find((x: { ticker: string }) => x.ticker === ticker);
        price = item?.price ?? null;
        return price;
      },
      { timeout: 10_000, message: `no cached price for ${ticker}` },
    )
    .not.toBeNull();
  return price as unknown as number;
}

export async function getPortfolio(request: APIRequestContext) {
  const res = await request.get('/api/portfolio');
  expect(res.status()).toBe(200);
  return res.json();
}

export async function apiTrade(
  request: APIRequestContext,
  ticker: string,
  side: 'buy' | 'sell',
  quantity: number,
) {
  return request.post('/api/portfolio/trade', { data: { ticker, side, quantity } });
}

/** Reset, then open the app and wait for the watchlist and a live connection. */
export async function freshPage(page: Page, request: APIRequestContext): Promise<void> {
  await resetAccount(request);
  await page.goto('/');
  await expect(tid(page, T.watchlistRow('AAPL'))).toBeVisible();
  await expectConnected(page);
}

/** The connection dot exposes data-state = connected | reconnecting | disconnected. */
export async function connectionState(page: Page): Promise<string> {
  return ((await tid(page, T.connection).getAttribute('data-state')) ?? '').toLowerCase();
}

export async function expectConnected(page: Page, timeout = 15_000): Promise<void> {
  await expect.poll(() => connectionState(page), { timeout }).toBe('connected');
}

type FakePrice = { ticker: string; price: number; previous_price?: number; reference_price?: number };

/**
 * Take over /api/stream/prices with a controllable fake. Each stream request waits until the test
 * calls `send(...)`, gets exactly that one event, and then the response ends, so the EventSource
 * reconnects (retry: 100ms) and the next request waits for the next `send`. `release()` removes the
 * route so the next reconnect reaches the real server.
 */
export async function controlStream(page: Page) {
  const pending: ((body: string) => void)[] = [];
  const queued: string[] = [];
  let requests = 0;
  const handler = async (route: import('@playwright/test').Route) => {
    requests++;
    const body = queued.length ? queued.shift()! : await new Promise<string>((r) => pending.push(r));
    try {
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
        body,
      });
    } catch {
      // The client gave up on this request (closed/recreated its EventSource) while it waited.
    }
  };
  await page.route('**/api/stream/prices', handler);
  return {
    get requests() {
      return requests;
    },
    send(prices: FakePrice[]) {
      const now = new Date().toISOString();
      const payload = {
        prices: prices.map((p) => {
          const prev = p.previous_price ?? p.price;
          return {
            ticker: p.ticker,
            price: p.price,
            previous_price: prev,
            reference_price: p.reference_price ?? p.price,
            direction: p.price > prev ? 'up' : p.price < prev ? 'down' : 'flat',
            timestamp: now,
          };
        }),
      };
      const body = `retry: 100\ndata: ${JSON.stringify(payload)}\n\n`;
      const waiter = pending.shift();
      if (waiter) waiter(body);
      else queued.push(body);
    },
    async release() {
      await page.unroute('**/api/stream/prices', handler);
      // Unblock any request still waiting; it will end at once and the client reconnects for real.
      while (pending.length) pending.shift()!('retry: 100\n\n');
    },
  };
}
