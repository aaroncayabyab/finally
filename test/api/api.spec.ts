import { test, expect } from '@playwright/test';
import { DEFAULT_TICKERS, INITIAL_CASH, apiTrade, getPortfolio, resetAccount, waitForPrice } from '../helpers';

/** API-level checks of PLAN.md §8 shapes, status codes and the single error format. */

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/;

function expectErrorShape(body: unknown) {
  expect(body).toEqual({ detail: expect.any(String) });
  expect((body as { detail: string }).detail.length).toBeGreaterThan(0);
}

test.beforeEach(async ({ request }) => {
  await resetAccount(request);
});

test.describe('system', () => {
  test('GET /api/health', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  test('unknown API path returns JSON 404, not the SPA', async ({ request }) => {
    const res = await request.get('/api/does-not-exist');
    expect(res.status()).toBe(404);
    expectErrorShape(await res.json());
  });

  test('root serves the frontend HTML', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/html');
  });
});

test.describe('portfolio', () => {
  test('GET /api/portfolio after reset', async ({ request }) => {
    const body = await getPortfolio(request);
    expect(body).toEqual({
      cash_balance: INITIAL_CASH,
      total_value: INITIAL_CASH,
      unrealized_pnl: 0,
      positions: [],
    });
  });

  test('POST /api/portfolio/reset returns the portfolio shape', async ({ request }) => {
    const res = await request.post('/api/portfolio/reset');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.cash_balance).toBe(INITIAL_CASH);
    expect(body.positions).toEqual([]);
    expect(body).toHaveProperty('total_value');
    expect(body).toHaveProperty('unrealized_pnl');
  });

  test('buy then sell: trade shape, cash math, position lifecycle', async ({ request }) => {
    await waitForPrice(request, 'AAPL');

    const buy = await apiTrade(request, 'aapl', 'buy', 2.5);
    expect(buy.status()).toBe(200);
    const b = await buy.json();
    expect(b).toMatchObject({ ticker: 'AAPL', side: 'buy', quantity: 2.5 });
    expect(typeof b.price).toBe('number');
    expect(b.price).toBeGreaterThan(0);
    expect(b.executed_at).toMatch(ISO);
    expect(b.cash_balance).toBeCloseTo(INITIAL_CASH - 2.5 * b.price, 2);

    let p = await getPortfolio(request);
    expect(p.cash_balance).toBeCloseTo(b.cash_balance, 2);
    expect(p.positions).toHaveLength(1);
    const pos = p.positions[0];
    expect(pos).toMatchObject({ ticker: 'AAPL', quantity: 2.5 });
    expect(pos.avg_cost).toBeCloseTo(b.price, 4);
    for (const k of ['current_price', 'market_value', 'unrealized_pnl', 'unrealized_pnl_percent']) {
      expect(pos).toHaveProperty(k);
    }
    // Each field is rounded to cents on its own, so allow one cent of rounding drift
    expect(Math.abs(p.total_value - (p.cash_balance + pos.market_value))).toBeLessThanOrEqual(0.0101);

    // Partial sell keeps the avg cost
    const sell1 = await apiTrade(request, 'AAPL', 'sell', 1);
    expect(sell1.status()).toBe(200);
    p = await getPortfolio(request);
    expect(p.positions[0].quantity).toBeCloseTo(1.5, 6);
    expect(p.positions[0].avg_cost).toBeCloseTo(b.price, 4);

    // Selling the rest deletes the position
    const sell2 = await apiTrade(request, 'AAPL', 'sell', 1.5);
    expect(sell2.status()).toBe(200);
    const s2 = await sell2.json();
    p = await getPortfolio(request);
    expect(p.positions).toEqual([]);
    expect(p.cash_balance).toBeCloseTo(s2.cash_balance, 2);
  });

  test('weighted average cost on repeated buys', async ({ request }) => {
    await waitForPrice(request, 'MSFT');
    const a = await (await apiTrade(request, 'MSFT', 'buy', 1)).json();
    const b = await (await apiTrade(request, 'MSFT', 'buy', 3)).json();
    const p = await getPortfolio(request);
    const expected = (a.price * 1 + b.price * 3) / 4;
    expect(p.positions[0].quantity).toBeCloseTo(4, 6);
    expect(p.positions[0].avg_cost).toBeCloseTo(expected, 4);
  });

  test('400: insufficient cash', async ({ request }) => {
    await waitForPrice(request, 'NVDA');
    const res = await apiTrade(request, 'NVDA', 'buy', 1_000_000);
    expect(res.status()).toBe(400);
    expectErrorShape(await res.json());
    expect((await getPortfolio(request)).cash_balance).toBe(INITIAL_CASH);
  });

  test('400: insufficient shares', async ({ request }) => {
    await waitForPrice(request, 'AAPL');
    const res = await apiTrade(request, 'AAPL', 'sell', 1);
    expect(res.status()).toBe(400);
    expectErrorShape(await res.json());
  });

  test('400: no cached price for a ticker that is not priced', async ({ request }) => {
    // Valid format, but neither watched nor held, so nothing prices it.
    const res = await apiTrade(request, 'QQQQ', 'buy', 1);
    expect(res.status()).toBe(400);
    expectErrorShape(await res.json());
  });

  for (const [name, data] of [
    ['bad ticker format', { ticker: 'TOOLONG', side: 'buy', quantity: 1 }],
    ['ticker with digits', { ticker: 'AB1', side: 'buy', quantity: 1 }],
    ['invalid side', { ticker: 'AAPL', side: 'hold', quantity: 1 }],
    ['zero quantity', { ticker: 'AAPL', side: 'buy', quantity: 0 }],
    ['negative quantity', { ticker: 'AAPL', side: 'buy', quantity: -1 }],
    ['more than 4 decimals', { ticker: 'AAPL', side: 'buy', quantity: 1.23456 }],
    ['missing field', { ticker: 'AAPL', side: 'buy' }],
    ['non-numeric quantity', { ticker: 'AAPL', side: 'buy', quantity: 'ten' }],
  ] as const) {
    test(`422: ${name}`, async ({ request }) => {
      const res = await request.post('/api/portfolio/trade', { data });
      expect(res.status()).toBe(422);
      expectErrorShape(await res.json());
    });
  }

  test('GET /api/portfolio/history has the reset snapshot, then grows after a trade', async ({ request }) => {
    let res = await request.get('/api/portfolio/history');
    expect(res.status()).toBe(200);
    let body = await res.json();
    expect(Array.isArray(body.snapshots)).toBe(true);
    expect(body.snapshots.length).toBeGreaterThanOrEqual(1);
    expect(body.snapshots[0].total_value).toBeCloseTo(INITIAL_CASH, 2);
    expect(body.snapshots[0].recorded_at).toMatch(ISO);
    const before = body.snapshots.length;

    await waitForPrice(request, 'AAPL');
    expect((await apiTrade(request, 'AAPL', 'buy', 1)).status()).toBe(200);
    res = await request.get('/api/portfolio/history');
    body = await res.json();
    expect(body.snapshots.length).toBeGreaterThan(before);
    const times = body.snapshots.map((s: { recorded_at: string }) => Date.parse(s.recorded_at));
    expect([...times].sort((x, y) => x - y)).toEqual(times); // oldest first
  });

  test('reset clears positions, trades and history', async ({ request }) => {
    await waitForPrice(request, 'AAPL');
    await apiTrade(request, 'AAPL', 'buy', 1);
    await request.post('/api/watchlist', { data: { ticker: 'PYPL' } });
    await request.delete('/api/watchlist/NFLX');

    const res = await request.post('/api/portfolio/reset');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.cash_balance).toBe(INITIAL_CASH);
    expect(body.positions).toEqual([]);

    const wl = await (await request.get('/api/watchlist')).json();
    expect(wl.tickers.map((t: { ticker: string }) => t.ticker).sort()).toEqual([...DEFAULT_TICKERS].sort());

    const hist = await (await request.get('/api/portfolio/history')).json();
    expect(hist.snapshots).toHaveLength(1);
    expect(hist.snapshots[0].total_value).toBeCloseTo(INITIAL_CASH, 2);

    const chat = await (await request.get('/api/chat')).json();
    expect(chat.messages).toEqual([]);
  });
});

test.describe('watchlist', () => {
  test('GET /api/watchlist returns the 10 defaults with price fields', async ({ request }) => {
    const res = await request.get('/api/watchlist');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.tickers.map((t: { ticker: string }) => t.ticker).sort()).toEqual([...DEFAULT_TICKERS].sort());
    for (const t of body.tickers) {
      expect(Object.keys(t).sort()).toEqual(['previous_price', 'price', 'reference_price', 'ticker']);
    }
  });

  test('POST adds (normalized), repeat is a no-op, DELETE returns 204, second DELETE 404', async ({ request }) => {
    let res = await request.post('/api/watchlist', { data: { ticker: 'pypl' } });
    expect(res.status()).toBe(200);
    const item = await res.json();
    expect(item.ticker).toBe('PYPL');
    expect(Object.keys(item).sort()).toEqual(['previous_price', 'price', 'reference_price', 'ticker']);

    res = await request.post('/api/watchlist', { data: { ticker: 'PYPL' } });
    expect(res.status()).toBe(200);
    let wl = await (await request.get('/api/watchlist')).json();
    expect(wl.tickers.filter((t: { ticker: string }) => t.ticker === 'PYPL')).toHaveLength(1);

    // The simulator prices a new ticker immediately
    const price = await waitForPrice(request, 'PYPL');
    expect(price).toBeGreaterThan(0);

    res = await request.delete('/api/watchlist/PYPL');
    expect(res.status()).toBe(204);
    expect(await res.text()).toBe('');
    wl = await (await request.get('/api/watchlist')).json();
    expect(wl.tickers.map((t: { ticker: string }) => t.ticker)).not.toContain('PYPL');

    res = await request.delete('/api/watchlist/PYPL');
    expect(res.status()).toBe(404);
    expectErrorShape(await res.json());
  });

  test('class-suffix tickers are accepted', async ({ request }) => {
    const res = await request.post('/api/watchlist', { data: { ticker: 'brk.b' } });
    expect(res.status()).toBe(200);
    expect((await res.json()).ticker).toBe('BRK.B');
  });

  for (const bad of ['TOOLONG', '12', 'A-B', '', 'BRK.']) {
    test(`422: POST /api/watchlist with "${bad}"`, async ({ request }) => {
      const res = await request.post('/api/watchlist', { data: { ticker: bad } });
      expect(res.status()).toBe(422);
      expectErrorShape(await res.json());
    });
  }

  test('removing a held ticker from the watchlist keeps it priced and tradable', async ({ request }) => {
    await waitForPrice(request, 'TSLA');
    expect((await apiTrade(request, 'TSLA', 'buy', 1)).status()).toBe(200);
    expect((await request.delete('/api/watchlist/TSLA')).status()).toBe(204);
    const p = await getPortfolio(request);
    expect(p.positions[0].current_price).not.toBeNull();
    expect((await apiTrade(request, 'TSLA', 'sell', 1)).status()).toBe(200);
  });
});

test.describe('chat (LLM_MOCK=true)', () => {
  test('GET /api/chat empty after reset', async ({ request }) => {
    const res = await request.get('/api/chat');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ messages: [] });
  });

  test('mock "buy" executes 1 AAPL and is stored', async ({ request }) => {
    await waitForPrice(request, 'AAPL');
    const res = await request.post('/api/chat', { data: { message: 'Please BUY something' } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.role).toBe('assistant');
    expect(body.content).toBe('Buying 1 share of AAPL.');
    expect(body.created_at).toMatch(ISO);
    expect(body.actions.watchlist_changes).toEqual([]);
    expect(body.actions.trades).toHaveLength(1);
    expect(body.actions.trades[0]).toMatchObject({ ticker: 'AAPL', side: 'buy', quantity: 1, status: 'executed', error: null });
    expect(body.actions.trades[0].price).toBeGreaterThan(0);

    const p = await getPortfolio(request);
    expect(p.positions.map((x: { ticker: string }) => x.ticker)).toEqual(['AAPL']);

    const hist = await (await request.get('/api/chat')).json();
    expect(hist.messages).toHaveLength(2);
    expect(hist.messages[0]).toMatchObject({ role: 'user', content: 'Please BUY something', actions: null });
    expect(hist.messages[1]).toMatchObject({ role: 'assistant', content: 'Buying 1 share of AAPL.' });
  });

  test('mock "sell" with no AAPL held fails inline, not as an HTTP error', async ({ request }) => {
    const res = await request.post('/api/chat', { data: { message: 'sell' } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.content).toBe('Selling 1 share of AAPL.');
    expect(body.actions.trades[0]).toMatchObject({ ticker: 'AAPL', side: 'sell', status: 'failed' });
    expect(typeof body.actions.trades[0].error).toBe('string');
  });

  test('mock "add" / "remove" change the watchlist', async ({ request }) => {
    let body = await (await request.post('/api/chat', { data: { message: 'add something' } })).json();
    expect(body.content).toBe('Adding PYPL to your watchlist.');
    expect(body.actions.watchlist_changes[0]).toMatchObject({ ticker: 'PYPL', action: 'add', status: 'executed', error: null });
    let wl = await (await request.get('/api/watchlist')).json();
    expect(wl.tickers.map((t: { ticker: string }) => t.ticker)).toContain('PYPL');

    body = await (await request.post('/api/chat', { data: { message: 'remove it' } })).json();
    expect(body.content).toBe('Removing PYPL from your watchlist.');
    expect(body.actions.watchlist_changes[0]).toMatchObject({ ticker: 'PYPL', action: 'remove', status: 'executed' });
    wl = await (await request.get('/api/watchlist')).json();
    expect(wl.tickers.map((t: { ticker: string }) => t.ticker)).not.toContain('PYPL');
  });

  test('mock default response has no actions', async ({ request }) => {
    const body = await (await request.post('/api/chat', { data: { message: 'hello there' } })).json();
    expect(body.content).toBe('This is a mock response.');
    expect(body.actions).toEqual({ watchlist_changes: [], trades: [] });
  });

  test('422: missing message', async ({ request }) => {
    const res = await request.post('/api/chat', { data: {} });
    expect(res.status()).toBe(422);
    expectErrorShape(await res.json());
  });
});
