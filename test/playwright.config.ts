// test/playwright.config.ts
/**
 * Playwright configuration for the FinAlly E2E suite (PLAN.md §12).
 *
 * Global setup and teardown own the containers: there is no web server block and no mode that
 * points at an existing server, so the suite only ever resets accounts it created. One worker,
 * because every test resets the single shared account.
 */
import { defineConfig, devices } from "@playwright/test";

import { BASE_URL, NOKEY_URL } from "./support/helpers";

const VIEWPORT = { width: 1600, height: 1000 }; // the chat sidebar docks from 1280 px

export default defineConfig({
  testDir: ".",
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: VIEWPORT,
  },
  projects: [
    {
      name: "e2e",
      testMatch: "e2e/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: VIEWPORT },
    },
    {
      name: "nokey",
      testMatch: "nokey/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: NOKEY_URL, viewport: VIEWPORT },
    },
    {
      name: "packaging",
      testMatch: "packaging/**/*.spec.ts",
      timeout: 300_000,
    },
  ],
});
