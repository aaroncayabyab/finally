// test/e2e/chat.spec.ts
/**
 * AI chat against the mock LLM (PLAN.md §9 LLM Mock Mode, §12): replies, inline receipts for
 * executed and failed actions, the loading state, and history after a page refresh. Messages are
 * exactly "buy AAPL", "sell AAPL", "add PYPL", "remove PYPL" and "hello", since the mock matches
 * case-insensitive substrings in that order (RESEARCH Pitfall 9).
 */
import { expect, type Page, type Route, test } from "@playwright/test";

import { ID, openApp, resetAccount, usd } from "../support/helpers";

type PortfolioBody = { cash_balance: number };
type LogEntry = { role: string | null; text: string; receipts: string[] };

const assistant = (page: Page) =>
  page.locator(`[data-testid="${ID.chatMessage}"][data-role="assistant"]`);

/** Type a message and click Send. */
async function send(page: Page, text: string): Promise<void> {
  await page.getByTestId(ID.chatInput).fill(text);
  await page.getByTestId(ID.chatSend).click();
}

/** Send a message and wait until the assistant reply with `reply` is the last one shown. */
async function exchange(page: Page, text: string, reply: string): Promise<void> {
  const before = await assistant(page).count();
  await send(page, text);
  await expect(assistant(page)).toHaveCount(before + 1);
  await expect(assistant(page).last()).toContainText(reply);
}

/** Every message's role, text and receipts ("kind:status:ticker"), in order, read at once. */
function readLog(page: Page): Promise<LogEntry[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="chat-message"]')).map((m) => ({
      role: m.getAttribute("data-role"),
      text: (m.textContent ?? "").replace(/\s+/g, " ").trim(),
      receipts: Array.from(m.querySelectorAll('[data-testid="chat-receipt"]')).map(
        (r) =>
          `${r.getAttribute("data-kind")}:${r.getAttribute("data-status")}:${r.getAttribute("data-ticker")}`,
      ),
    })),
  );
}

test.describe("AI chat (mocked)", () => {
  test.beforeEach(async ({ page, request }) => {
    await resetAccount(request);
    await openApp(page);
    await expect(page.getByTestId(ID.chatEmpty)).toBeVisible();
  });

  test("a failed trade shows its reason inline", async ({ page }) => {
    await exchange(page, "sell AAPL", "Selling 1 share of AAPL.");

    const receipt = assistant(page).last().getByTestId(ID.chatReceipt);
    await expect(receipt).toHaveCount(1);
    await expect(receipt).toHaveAttribute("data-kind", "trade");
    await expect(receipt).toHaveAttribute("data-status", "failed");
    await expect(receipt).toHaveAttribute("data-ticker", "AAPL");
    await expect(receipt).toContainText("Insufficient shares");
    await expect(page.getByTestId(ID.cash)).toHaveText("$10,000.00");
  });

  test("an executed trade appears inline and in the portfolio", async ({ page, request }) => {
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/api/chat") && r.request().method() === "POST",
      ),
      send(page, "buy AAPL"),
    ]);
    expect(res.status()).toBe(200);

    const reply = assistant(page).last();
    await expect(reply).toContainText("Buying 1 share of AAPL.");
    const receipt = reply.getByTestId(ID.chatReceipt);
    await expect(receipt).toHaveCount(1);
    await expect(receipt).toHaveAttribute("data-kind", "trade");
    await expect(receipt).toHaveAttribute("data-status", "executed");
    await expect(receipt).toHaveAttribute("data-ticker", "AAPL");
    await expect(page.getByTestId(ID.position("AAPL"))).toBeVisible();

    // Cash comes from the server after the chat call, not from moving prices on the page.
    const portfolio = await request.get("/api/portfolio");
    expect(portfolio.status()).toBe(200);
    const { cash_balance }: PortfolioBody = await portfolio.json();
    expect(cash_balance).toBeLessThan(10_000);
    await expect(page.getByTestId(ID.cash)).toHaveText(usd(cash_balance));
  });

  test("watchlist changes from chat add and remove the row", async ({ page }) => {
    await exchange(page, "add PYPL", "Adding PYPL to your watchlist.");
    const added = assistant(page).last().getByTestId(ID.chatReceipt);
    await expect(added).toHaveCount(1);
    await expect(added).toHaveAttribute("data-kind", "watchlist");
    await expect(added).toHaveAttribute("data-status", "executed");
    await expect(added).toHaveAttribute("data-ticker", "PYPL");
    await expect(page.getByTestId(ID.row("PYPL"))).toBeVisible();

    await exchange(page, "remove PYPL", "Removing PYPL from your watchlist.");
    const removed = assistant(page).last().getByTestId(ID.chatReceipt);
    await expect(removed).toHaveAttribute("data-kind", "watchlist");
    await expect(removed).toHaveAttribute("data-status", "executed");
    await expect(page.getByTestId(ID.row("PYPL"))).toHaveCount(0);
  });

  test("a message with no keyword gets the default reply and no receipt", async ({ page }) => {
    await exchange(page, "hello", "This is a mock response.");
    await expect(assistant(page).last().getByTestId(ID.chatReceipt)).toHaveCount(0);
  });

  test("a loading indicator shows and Send is disabled while a reply is pending", async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = async (route: Route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    };
    await page.route("**/api/chat", handler);

    await send(page, "hello");
    await expect(page.getByTestId(ID.chatLoading)).toBeVisible();
    await expect(page.getByTestId(ID.chatSend)).toBeDisabled();

    release();
    await expect(page.getByTestId(ID.chatLoading)).toBeHidden();
    await expect(assistant(page).last()).toContainText("This is a mock response.");
    await page.unroute("**/api/chat", handler);
  });

  test("the conversation and its receipts survive a page refresh", async ({ page }) => {
    await exchange(page, "sell AAPL", "Selling 1 share of AAPL.");
    await exchange(page, "buy AAPL", "Buying 1 share of AAPL.");
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(4);

    const before = await readLog(page);
    expect(before.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(before[1].receipts).toEqual(["trade:failed:AAPL"]);
    expect(before[3].receipts).toEqual(["trade:executed:AAPL"]);

    await page.reload();
    await expect(page.getByTestId(ID.row("AAPL"))).toBeVisible();
    await expect(page.getByTestId(ID.chatMessage)).toHaveCount(4);
    await expect(page.getByTestId(ID.chatReceipt)).toHaveCount(2);

    const after = await readLog(page);
    expect(after.map((m) => [m.role, m.receipts])).toEqual(
      before.map((m) => [m.role, m.receipts]),
    );
    expect(after[1].text).toContain("Insufficient shares");
    expect(after[3].text).toContain("Buying 1 share of AAPL.");
  });
});
