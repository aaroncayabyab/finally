import { test, expect } from '@playwright/test';
import { DEFAULT_TICKERS, resetAccount } from '../helpers';

/** PLAN.md §6 SSE format, read with Node's fetch (Playwright's request fixture buffers whole bodies). */

type Price = {
  ticker: string;
  price: number | null;
  previous_price: number | null;
  reference_price: number | null;
  direction: 'up' | 'down' | 'flat';
  timestamp: string;
};

async function readEvents(url: string, count: number, timeoutMs = 10_000): Promise<{ prices: Price[] }[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const events: { prices: Price[] }[] = [];
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'text/event-stream' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (events.length < count) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.search(/\r?\n\r?\n/)) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, '');
        const data = block
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
          .join('\n');
        if (data) events.push(JSON.parse(data));
      }
    }
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
  return events;
}

test.beforeEach(async ({ request }) => {
  await resetAccount(request);
});

test('GET /api/stream/prices sends full state at once, then ticks with all tickers', async ({ baseURL }) => {
  const started = Date.now();
  const events = await readEvents(`${baseURL}/api/stream/prices`, 4);
  expect(events.length).toBe(4);
  // ~500ms ticks: 4 events (1 immediate + 3 ticks) well under 5s
  expect(Date.now() - started).toBeLessThan(5_000);

  const first = events[0];
  const tickers = first.prices.map((p) => p.ticker);
  for (const t of DEFAULT_TICKERS) expect(tickers).toContain(t);

  for (const ev of events) {
    for (const p of ev.prices) {
      expect(Object.keys(p).sort()).toEqual(
        ['direction', 'previous_price', 'price', 'reference_price', 'ticker', 'timestamp'],
      );
      expect(['up', 'down', 'flat']).toContain(p.direction);
      // direction compares unrounded prices (app/market/models.py), so it can be up/down while both
      // round to the same cents. Only when the sent prices differ must it agree.
      if (p.price != null && p.previous_price != null && p.price !== p.previous_price) {
        expect(p.direction).toBe(p.price > p.previous_price ? 'up' : 'down');
      }
      expect(Number.isNaN(Date.parse(p.timestamp))).toBe(false);
    }
  }

  // Prices move under the simulator
  const aapl = events.map((e) => e.prices.find((p) => p.ticker === 'AAPL')!.price);
  expect(new Set(aapl).size).toBeGreaterThan(1);
});

test('stream includes a newly added ticker', async ({ request, baseURL }) => {
  expect((await request.post('/api/watchlist', { data: { ticker: 'ZZZZ' } })).status()).toBe(200);
  const events = await readEvents(`${baseURL}/api/stream/prices`, 2);
  const z = events[events.length - 1].prices.find((p) => p.ticker === 'ZZZZ');
  expect(z).toBeDefined();
  expect(z!.price).toBeGreaterThan(0);
});
