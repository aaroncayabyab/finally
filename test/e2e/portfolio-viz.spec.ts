// test/e2e/portfolio-viz.spec.ts
/**
 * Portfolio visuals (PLAN.md §10, §12): heatmap tiles are sized by portfolio weight and colored
 * by P&L, and the P&L chart has data points after trading. A tile's sign and fill are read
 * together in one evaluate, since live prices can flip a sign between two reads (RESEARCH
 * Pitfall 10).
 */
import { expect, test } from "@playwright/test";

import { apiTrade, ID, openApp, resetAccount } from "../support/helpers";

type TileRead = { ticker: string; sign: string | null; fill: string };

const UP_POLE = "--color-heat-up";
const DOWN_POLE = "--color-heat-down";

test.describe("portfolio visuals", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await apiTrade(request, "AAPL", "buy", 10);
    await apiTrade(request, "JPM", "buy", 1);
    await openApp(page);
  });

  test("heatmap tiles are sized by portfolio weight", async ({ page }) => {
    const aapl = page.getByTestId(ID.tile("AAPL"));
    const jpm = page.getByTestId(ID.tile("JPM"));
    await expect(aapl).toBeVisible();
    await expect(jpm).toBeVisible();

    const a = await aapl.boundingBox();
    const j = await jpm.boundingBox();
    expect(a).not.toBeNull();
    expect(j).not.toBeNull();
    expect(a!.width * a!.height).toBeGreaterThan(j!.width * j!.height);
  });

  test("heatmap tiles are colored by the sign of their P&L", async ({ page }) => {
    await expect(page.getByTestId(ID.tile("AAPL"))).toBeVisible();

    const readTiles = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid^="heatmap-tile-"]')).map((g) => ({
          ticker: (g.getAttribute("data-testid") ?? "").replace("heatmap-tile-", ""),
          sign: g.getAttribute("data-pnl-sign"),
          fill: g.querySelector("rect")?.getAttribute("style") ?? "",
        })),
      );

    // The sign is judged on the 2-decimal percentage the tile shows, while the fill mixes in the
    // pole from 0.0025 % up. So a pole never contradicts the sign, an up or down sign always
    // names its pole, and only a "flat" sign may carry a faint tint.
    const violations = (tiles: TileRead[]): string[] =>
      tiles.flatMap((t) => {
        const up = t.fill.includes(UP_POLE);
        const down = t.fill.includes(DOWN_POLE);
        const bad =
          (up && down) ||
          (up && t.sign === "down") ||
          (down && t.sign === "up") ||
          (t.sign === "up" && !up) ||
          (t.sign === "down" && !down);
        return bad ? [`${t.ticker}: sign ${t.sign}, style "${t.fill}"`] : [];
      });

    // Freshly bought positions start flat. Poll until a tile has moved to a colored sign, and
    // record every read that breaks the rule, so a passing poll cannot hide an earlier mismatch.
    const seen: string[] = [];
    await expect
      .poll(
        async () => {
          const tiles = await readTiles();
          expect(tiles.length).toBeGreaterThanOrEqual(2);
          seen.push(...violations(tiles));
          return tiles.some((t) => t.sign === "up" || t.sign === "down");
        },
        { timeout: 20_000 },
      )
      .toBe(true);

    const final = await readTiles();
    seen.push(...violations(final));
    // The poll ended on a read with an up or down tile, which the rule says names its pole
    // (var(--color-heat-up) or var(--color-heat-down)), so a colored tile was seen.
    expect(seen, "heatmap fill contradicts its P&L sign").toEqual([]);
  });

  test("the P&L chart has at least two points after trading", async ({ page }) => {
    const chart = page.getByTestId(ID.pnlChart);
    await expect(chart).toBeVisible();
    await expect
      .poll(async () => Number(await chart.getAttribute("data-points")))
      .toBeGreaterThanOrEqual(2);
  });
});
