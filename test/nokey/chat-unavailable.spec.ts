// test/nokey/chat-unavailable.spec.ts
/**
 * Without an OpenAI key (PLAN.md §5, §8): chat answers 503 with a detail naming OPENAI_API_KEY
 * and stores nothing, the UI shows its notice and disables Send, and everything else still works.
 * Runs in the nokey project, against finally-e2e-nokey on 127.0.0.1:8002 (no env at all).
 */
import { expect, test } from "@playwright/test";

import { ID, openApp, resetAccount } from "../support/helpers";

test.describe("chat without an OpenAI key", () => {
  test.beforeEach(async ({ request }) => {
    await resetAccount(request);
  });

  test("POST /api/chat returns 503 naming OPENAI_API_KEY and stores nothing", async ({
    request,
  }) => {
    const res = await request.post("/api/chat", { data: { message: "hello" } });
    expect(res.status()).toBe(503);
    const body: { detail: unknown } = await res.json();
    expect(typeof body.detail).toBe("string");
    expect(body.detail as string).toContain("OPENAI_API_KEY");

    const history = await request.get("/api/chat");
    expect(history.status()).toBe(200);
    const stored: { messages: unknown[] } = await history.json();
    expect(stored.messages).toEqual([]);
  });

  test("the chat panel shows the unavailable notice and disables Send", async ({ page }) => {
    await openApp(page);
    await page.getByTestId(ID.chatInput).fill("hello");
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/api/chat") && r.request().method() === "POST",
      ),
      page.getByTestId(ID.chatSend).click(),
    ]);
    expect(res.status()).toBe(503);

    // The log or the bar above the composer renders it, depending on the conversation.
    const notice = page.getByTestId(ID.chatUnavailable).first();
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("OPENAI_API_KEY");
    await expect(page.getByTestId(ID.chatSend)).toBeDisabled();
  });

  test("prices stream and a manual buy still fills", async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId(ID.conn)).toHaveText("Live");

    const price = page.getByTestId(ID.price("AAPL"));
    await expect(price).toHaveText(/^\$\d/);
    const first = await price.innerText();
    await expect.poll(() => price.innerText(), { timeout: 10_000 }).not.toBe(first);

    await page.getByTestId(ID.tradeTicker).fill("AAPL");
    await page.getByTestId(ID.tradeQty).fill("1");
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/api/portfolio/trade") && r.request().method() === "POST",
      ),
      page.getByTestId(ID.buy).click(),
    ]);
    expect(res.status()).toBe(200);
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();
  });
});
