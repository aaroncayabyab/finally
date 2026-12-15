import { test, expect, Locator } from '@playwright/test';
import { T, apiTrade, resetAccount, tid, waitForPrice } from '../helpers';

/** Read the painted colour of a heatmap cell: its own fill/background, or that of a rect inside it. */
async function cellRgb(cell: Locator): Promise<[number, number, number]> {
  const color = await cell.evaluate((el) => {
    const pick = (e: Element) => {
      const cs = getComputedStyle(e);
      const fill = e.getAttribute('fill') || cs.fill;
      if (fill && fill !== 'none' && !fill.startsWith('url')) return fill;
      const bg = cs.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
      return null;
    };
    const target = el.tagName.toLowerCase() === 'rect' ? el : el.querySelector('rect') ?? el;
    const raw = pick(target) ?? pick(el);
    if (!raw) return null;
    // Normalise any CSS colour (hex, named, rgb) through a canvas
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = raw;
    return ctx.fillStyle as string; // "#rrggbb" or "rgba(...)"
  });
  if (!color) throw new Error('heatmap cell has no colour');
  if (color.startsWith('#')) {
    return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number];
  }
  const m = color.match(/(\d+(\.\d+)?)/g)!.map(Number);
  return [m[0], m[1], m[2]];
}

test.beforeEach(async ({ request }) => {
  await resetAccount(request);
});

test('heatmap shows one cell per position, coloured by P&L sign', async ({ page, request }) => {
  for (const t of ['AAPL', 'MSFT', 'TSLA']) {
    await waitForPrice(request, t);
    expect((await apiTrade(request, t, 'buy', 3)).status()).toBe(200);
  }
  await page.goto('/');
  const heatmap = tid(page, T.heatmap);
  await expect(heatmap).toBeVisible();

  for (const t of ['AAPL', 'MSFT', 'TSLA']) {
    const cell = tid(page, T.heatmapCell(t));
    await expect(cell).toBeVisible();
    await expect(cell).toHaveAttribute('data-pnl', /^(up|down|flat)$/);
  }

  // Wait for prices to drift so P&L is non-zero, then check colour agrees with the sign the cell reports.
  await expect
    .poll(async () => {
      const results: boolean[] = [];
      for (const t of ['AAPL', 'MSFT', 'TSLA']) {
        const cell = tid(page, T.heatmapCell(t));
        const pnl = await cell.getAttribute('data-pnl');
        if (pnl === 'flat') return 'flat';
        const [r, g] = await cellRgb(cell);
        results.push(pnl === 'up' ? g > r : r > g);
      }
      return results.every(Boolean) ? 'ok' : `mismatch ${JSON.stringify(results)}`;
    }, { timeout: 15_000, intervals: [250] })
    .toBe('ok');
});

test('heatmap is empty-state with no positions', async ({ page }) => {
  await page.goto('/');
  await expect(tid(page, T.heatmap)).toBeVisible();
  await expect(tid(page, T.heatmapEmpty)).toBeVisible();
  await expect(page.locator('[data-testid^="heatmap-tile-"]')).toHaveCount(0);
});

test('P&L chart draws a line from snapshots plus the live point', async ({ page, request }) => {
  await waitForPrice(request, 'AAPL');
  expect((await apiTrade(request, 'AAPL', 'buy', 5)).status()).toBe(200);
  const hist = await (await request.get('/api/portfolio/history')).json();
  expect(hist.snapshots.length).toBeGreaterThanOrEqual(2);

  await page.goto('/');
  const chart = tid(page, T.pnlChart);
  await expect(chart).toBeVisible();
  // history snapshots + 1 live point
  await expect
    .poll(async () => Number(await tid(page, T.pnlChartBody).getAttribute('data-points')))
    .toBeGreaterThanOrEqual(hist.snapshots.length + 1);
  // Recharts renders the series as a path with a non-trivial "d" attribute
  const line = chart.locator('path.recharts-curve, .recharts-line path').first();
  await expect(line).toBeAttached();
  await expect
    .poll(async () => ((await line.getAttribute('d')) ?? '').split(/[ML]/).filter((s) => s.trim()).length)
    .toBeGreaterThanOrEqual(2);
});

test('positions table shows all columns for a holding', async ({ page, request }) => {
  await waitForPrice(request, 'NVDA');
  expect((await apiTrade(request, 'NVDA', 'buy', 1.5)).status()).toBe(200);
  await page.goto('/');
  const table = tid(page, T.positionsTable);
  await expect(table).toBeVisible();
  for (const h of [/ticker/i, /qty|quantity/i, /avg/i, /price/i, /p&l|pnl/i, /%/]) {
    await expect(table).toContainText(h);
  }
  const row = tid(page, T.positionRow('NVDA'));
  await expect(row).toContainText('NVDA');
  await expect(row).toContainText('1.5');
});
