// test/e2e/sse.spec.ts
/**
 * SSE resilience (PLAN.md §6, §12): when the price stream drops, the connection pill leaves Live
 * and comes back once the stream returns, with prices moving again. Two drops are covered
 * (RESEARCH Pattern 6): a route-controlled one, whose reconnect is held open so the in-between
 * state can be asserted directly, and a real `docker restart` of the harness's own container,
 * which also guards the fast-shutdown fix from 04-01.
 */
import { expect, type Page, type Route, test } from "@playwright/test";

import {
  assertThrowaway,
  BASE_URL,
  docker,
  ID,
  openApp,
  resetAccount,
  waitForHealth,
} from "../support/helpers";

const STREAM = "**/api/stream/prices";
const DROPPED = /^(reconnecting|disconnected)$/;

/** One finite SSE response in the PLAN.md §6 shape: a short retry, one event, then the end. */
function finiteStreamBody(): string {
  const payload = {
    prices: [
      {
        ticker: "AAPL",
        price: 190.0,
        previous_price: 190.0,
        reference_price: 190.0,
        direction: "flat",
        timestamp: new Date().toISOString(),
      },
    ],
  };
  return `retry: 300\n\ndata: ${JSON.stringify(payload)}\n\n`;
}

/** Wait until the AAPL price text changes from what it shows now. */
async function expectAaplMoving(page: Page): Promise<void> {
  const price = page.getByTestId(ID.price("AAPL"));
  await expect(price).toHaveText(/^\$\d/);
  const first = await price.innerText();
  await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);
}

test.describe("SSE reconnection", () => {
  test.beforeEach(async ({ request }) => {
    await resetAccount(request);
  });

  test("a dropped stream shows reconnecting, then Live again with moving prices", async ({
    page,
  }) => {
    let requests = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = async (route: Route) => {
      requests += 1;
      if (requests === 1) {
        // Opens the stream, delivers one event and ends it, so the browser starts to retry.
        await route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
          body: finiteStreamBody(),
        });
        return;
      }
      if (requests === 2) await held; // keep the reconnect pending until the test releases it
      await route.continue();
    };
    // Registered before the first navigation, so the very first stream request is ours.
    await page.route(STREAM, handler);

    try {
      await page.goto("/");
      await expect(page.getByTestId(ID.row("AAPL"))).toBeVisible();

      await expect.poll(() => requests).toBeGreaterThanOrEqual(2);
      const pill = page.getByTestId(ID.conn);
      await expect(pill).toHaveAttribute("data-state", DROPPED);
      await expect(pill).not.toHaveText("Live");

      release();
      await expect(pill).toHaveAttribute("data-state", "connected");
      await expect(pill).toHaveText("Live");
      await expectAaplMoving(page);
    } finally {
      release();
      await page.unroute(STREAM, handler);
    }
  });

  test("a real server restart drops the stream and the app reconnects", async ({ page }) => {
    const container = process.env.E2E_CONTAINER;
    test.skip(!container, "needs the harness-owned finally-e2e container");
    test.setTimeout(90_000);
    assertThrowaway(container!);

    await openApp(page);
    const pill = page.getByTestId(ID.conn);

    // Record every state the pill passes through, so a fast restart cannot hide the drop.
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="connection-status"]');
      if (el === null) throw new Error("connection-status not found");
      const states: (string | null)[] = [el.getAttribute("data-state")];
      (window as unknown as { __connStates: (string | null)[] }).__connStates = states;
      new MutationObserver(() => states.push(el.getAttribute("data-state"))).observe(el, {
        attributes: true,
        attributeFilter: ["data-state"],
      });
    });

    try {
      const started = Date.now();
      docker(["restart", "-t", "10", container!]);
      const elapsed = Date.now() - started;
      // Fast only because the server closes its SSE streams on SIGTERM (04-01).
      expect(elapsed, `docker restart took ${elapsed} ms`).toBeLessThan(10_000);

      await expect(pill).toHaveAttribute("data-state", "connected", { timeout: 30_000 });
      const seen = await page.evaluate(
        () => (window as unknown as { __connStates: (string | null)[] }).__connStates,
      );
      expect(seen, `pill states: ${seen.join(" → ")}`).toEqual(
        expect.arrayContaining([expect.stringMatching(DROPPED)]),
      );
      await expectAaplMoving(page);
    } finally {
      // Later files must start against a healthy container, whatever happened above.
      await waitForHealth(BASE_URL);
    }
  });
});
