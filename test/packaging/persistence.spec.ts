// test/packaging/persistence.spec.ts
/**
 * PKG-02: a position, a watchlist change and a chat exchange survive docker stop, removal, a
 * rebuild and a new container on the same named volume (PLAN.md §11 "Database Persistence").
 *
 * Throwaway resources only: container finally-e2e-persist on 127.0.0.1:8003, volume
 * finally-e2e-persist-data and the extra tag finally:e2e-persist, all removed in finally.
 */
import { expect, test } from "@playwright/test";

import { docker, E2E_IMAGE, publishLoopback, REPO_ROOT, waitForHealth } from "../support/helpers";
import {
  apiAt,
  containerExists,
  PERSIST_IMAGE,
  removeContainer,
  removeImage,
  removeVolume,
  timedStop,
} from "../support/packaging";

const CONTAINER = "finally-e2e-persist";
const VOLUME = "finally-e2e-persist-data";
const PORT = 8003;
const BASE = `http://127.0.0.1:${PORT}`;
const api = apiAt(PORT);

function runOn(image: string): void {
  docker([
    "run",
    "-d",
    "--name",
    CONTAINER,
    "--volume",
    `${VOLUME}:/app/db`,
    "--publish",
    publishLoopback(PORT),
    "-e",
    "LLM_MOCK=true",
    "--stop-timeout",
    "10",
    image,
  ]);
}

function cleanup(): void {
  removeContainer(CONTAINER);
  removeVolume(VOLUME);
  removeImage(PERSIST_IMAGE);
}

test("data survives stop, removal, a rebuild and a new container on the same volume", async () => {
  cleanup(); // leftovers from an interrupted run would hold the port or seed old data
  try {
    // --- first container: make durable changes through the API ---
    runOn(E2E_IMAGE);
    await waitForHealth(BASE, 60_000);
    const first = await api();
    try {
      expect((await first.post("/api/watchlist", { data: { ticker: "PYPL" } })).status()).toBe(200);
      const trade = await first.post("/api/portfolio/trade", {
        data: { ticker: "AAPL", side: "buy", quantity: 1 },
      });
      expect(trade.status(), await trade.text()).toBe(200);
      const chat = await first.post("/api/chat", { data: { message: "hello" } });
      expect(chat.status(), await chat.text()).toBe(200);
    } finally {
      await first.dispose();
    }

    // --- stop and remove: the volume is all that remains ---
    const stopMs = timedStop(CONTAINER);
    expect(stopMs).toBeLessThan(5000);
    docker(["rm", CONTAINER]);
    expect(containerExists(CONTAINER)).toBe(false);

    // --- rebuild (cached layers, new label) and run a new container on the same volume ---
    docker(["build", "--build-arg", "GIT_SHA=persist-check", "-t", PERSIST_IMAGE, REPO_ROOT]);
    runOn(PERSIST_IMAGE);
    await waitForHealth(BASE, 60_000);

    const second = await api();
    try {
      const portfolio = await (await second.get("/api/portfolio")).json();
      const aapl = portfolio.positions.filter((p: { ticker: string }) => p.ticker === "AAPL");
      expect(aapl.map((p: { quantity: number }) => p.quantity)).toEqual([1]);

      const watchlist = await (await second.get("/api/watchlist")).json();
      expect(watchlist.tickers.map((t: { ticker: string }) => t.ticker)).toContain("PYPL");

      const history = await (await second.get("/api/chat")).json();
      expect(history.messages.map((m: { role: string; content: string }) => m.role)).toEqual([
        "user",
        "assistant",
      ]);
      expect(history.messages[0].content).toBe("hello");
    } finally {
      await second.dispose();
    }
  } finally {
    cleanup();
  }
});
