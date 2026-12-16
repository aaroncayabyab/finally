// test/support/helpers.ts
/**
 * Shared support for the E2E suite: names and ports of the throwaway containers, the selector map,
 * money parsing, a no-shell docker wrapper with safety guards, API helpers and page helpers.
 *
 * The harness only ever talks to containers it created itself (finally-e2e*, loopback ports other
 * than 8000), so a test run can never reset the user's real account (RESEARCH Pitfall 8).
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

import { type APIRequestContext, expect, type Page } from "@playwright/test";

// --- names and ports ---

/** Repository root: two levels up from test/support. */
export const REPO_ROOT = path.resolve(__dirname, "..", "..");

export const E2E_IMAGE = "finally:e2e";
export const E2E_CONTAINER = "finally-e2e";
export const NOKEY_CONTAINER = "finally-e2e-nokey";

export const E2E_PORT = Number(process.env.E2E_PORT ?? 8001);
export const NOKEY_PORT = Number(process.env.E2E_NOKEY_PORT ?? 8002);

export const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
export const NOKEY_URL = `http://127.0.0.1:${NOKEY_PORT}`;

/** The seeded watchlist, in PLAN.md §7 order. */
export const DEFAULT_WATCHLIST: string[] = [
  "AAPL",
  "GOOGL",
  "MSFT",
  "AMZN",
  "TSLA",
  "NVDA",
  "META",
  "JPM",
  "V",
  "NFLX",
];

// --- selector map (data-testid values quoted from frontend/) ---

export const ID = {
  // header
  total: "header-total",
  cash: "header-cash",
  pnl: "header-pnl",
  conn: "connection-status",
  reset: "reset-button",
  resetDialog: "reset-dialog",
  resetConfirm: "reset-confirm",
  resetCancel: "reset-cancel",
  // watchlist
  watchlist: "watchlist",
  row: (t: string) => `watchlist-row-${t}`,
  select: (t: string) => `watchlist-select-${t}`,
  price: (t: string) => `price-${t}`,
  change: (t: string) => `change-${t}`,
  sparkline: (t: string) => `sparkline-${t}`,
  remove: (t: string) => `watchlist-remove-${t}`,
  addInput: "watchlist-add-input",
  addSubmit: "watchlist-add-submit",
  addError: "watchlist-add-error",
  addNotice: "watchlist-add-notice",
  // main chart
  mainChart: "main-chart",
  // trade bar
  tradeTicker: "trade-ticker",
  tradeQty: "trade-quantity",
  buy: "trade-buy",
  sell: "trade-sell",
  tradeMsg: "trade-message",
  // portfolio
  positions: "positions-table",
  position: (t: string) => `position-row-${t}`,
  heatmap: "heatmap",
  tile: (t: string) => `heatmap-tile-${t}`,
  pnlChart: "pnl-chart",
  // chat
  chatSlot: "chat-slot",
  chatPanel: "chat-panel",
  chatLog: "chat-log",
  chatEmpty: "chat-empty",
  chatInput: "chat-input",
  chatSend: "chat-send",
  chatMessage: "chat-message",
  chatReceipt: "chat-receipt",
  chatLoading: "chat-loading",
  chatUnavailable: "chat-unavailable",
} as const;

// --- docker and guards ---

/** Run docker with an argument list (never a shell string) and return trimmed stdout. */
export function docker(
  args: string[],
  opts: { allowFail?: boolean; inherit?: boolean } = {},
): string {
  try {
    const out = execFileSync("docker", args, {
      encoding: "utf8",
      stdio: opts.inherit ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    return (out ?? "").trim();
  } catch (err) {
    if (opts.allowFail) return "";
    throw err;
  }
}

/** The current git HEAD, used as the image revision label, or "unknown" outside a checkout. */
export function gitSha(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

/** A docker --publish value bound to loopback only (PLAN.md §11 "Network Exposure"). */
export function publishLoopback(port: number): string {
  return `127.0.0.1:${port}:8000`;
}

/** Refuse to touch any container the harness does not own. */
export function assertThrowaway(name: string): void {
  if (!name.startsWith("finally-e2e")) {
    throw new Error(`Refusing to manage container "${name}": E2E names must start with finally-e2e`);
  }
}

/** Refuse the user's app port, so the suite can never reset the real account. */
export function assertTestPort(port: number): void {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid E2E port: ${port}`);
  }
  if (port === 8000) {
    throw new Error("Refusing to use port 8000: it belongs to the user's FinAlly container");
  }
}

/** Poll /api/health every 500 ms until it answers 200, or throw with the last error. */
export async function waitForHealth(url: string, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "no response yet";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.status === 200) return;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url}/api/health not healthy after ${timeoutMs} ms: ${last}`);
}

// --- money (mirrors frontend/lib/format.ts) ---

/** Parse "$10,000.00" or "−$12.30" (U+2212 minus); the dash placeholder "—" gives null. */
export function parseMoney(text: string): number | null {
  const t = text.trim();
  if (t === "—") return null;
  const negative = t.includes("−") || t.startsWith("-");
  const n = Number(t.replace(/[^0-9.]/g, ""));
  return negative ? -n : n;
}

const usdFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format a non-negative amount exactly as the header shows it: "$10,000.00". */
export function usd(n: number): string {
  return usdFormat.format(n);
}

// --- API helpers (request fixture sends no Origin header, so the same-origin guard passes) ---

/** Restore the seeded account: $10,000 cash, default watchlist, no history. */
export async function resetAccount(request: APIRequestContext): Promise<void> {
  const res = await request.post("/api/portfolio/reset");
  expect(res.status(), `reset failed: ${await res.text()}`).toBe(200);
}

/** Execute a trade through the API and return the parsed trade response. */
export async function apiTrade(
  request: APIRequestContext,
  ticker: string,
  side: "buy" | "sell",
  quantity: number,
) {
  const res = await request.post("/api/portfolio/trade", { data: { ticker, side, quantity } });
  expect(res.status(), `trade failed: ${await res.text()}`).toBe(200);
  return res.json();
}

/** Add a ticker to the watchlist through the API and return the parsed entry. */
export async function apiAddTicker(request: APIRequestContext, ticker: string) {
  const res = await request.post("/api/watchlist", { data: { ticker } });
  expect(res.status(), `add ticker failed: ${await res.text()}`).toBe(200);
  return res.json();
}

// --- page helpers ---

/** Open the app and wait for the watchlist and a live price stream (never network idle). */
export async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId(ID.row("AAPL"))).toBeVisible();
  await expect(page.getByTestId(ID.conn)).toHaveAttribute("data-state", "connected");
}

/** Tickers of the watchlist rows, in DOM order, read in one evaluate. */
export async function rowTickers(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid^="watchlist-row-"]')).map((el) =>
      (el.getAttribute("data-testid") ?? "").replace("watchlist-row-", ""),
    ),
  );
}
