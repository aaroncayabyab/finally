// test/packaging/compose.spec.ts
/**
 * PKG-04: docker-compose.yml starts the same image on 127.0.0.1 with a volume named exactly as
 * configured (no project prefix), and down keeps that volume (PLAN.md §11 "Docker Compose").
 *
 * The compose file runs from a temporary copy with no env file, under the finally-e2e-compose
 * project and FINALLY_* overrides, so only throwaway resources are created.
 */
import { expect, test } from "@playwright/test";

import { docker, waitForHealth } from "../support/helpers";
import {
  apiAt,
  compose,
  COMPOSE_PROJECT,
  containerExists,
  removeContainer,
  removeLayout,
  removeVolume,
  tempLayout,
  volumeExists,
} from "../support/packaging";

const CONTAINER = "finally-e2e-compose";
const VOLUME = "finally-e2e-compose-data";
const PORT = 8006;
const BASE = `http://127.0.0.1:${PORT}`;
const ENV = {
  FINALLY_IMAGE: "finally:e2e",
  FINALLY_CONTAINER: CONTAINER,
  FINALLY_VOLUME: VOLUME,
  FINALLY_PORT: String(PORT),
};
const api = apiAt(PORT);

test("compose up, down and up again keep one named volume and its data", async () => {
  removeContainer(CONTAINER);
  removeVolume(VOLUME);
  const dir = tempLayout(["docker-compose.yml"]);
  try {
    // --- up: loopback only, volume named exactly FINALLY_VOLUME ---
    const up = compose(dir, ["up", "-d", "--no-build"], ENV);
    expect(up.status, up.stderr).toBe(0);
    await waitForHealth(BASE, 60_000);
    expect(docker(["port", CONTAINER, "8000"])).toBe(`127.0.0.1:${PORT}`);
    expect(volumeExists(VOLUME)).toBe(true);
    expect(docker(["volume", "ls", "-q", "--filter", `name=${COMPOSE_PROJECT}_`])).toBe("");

    const first = await api();
    try {
      const trade = await first.post("/api/portfolio/trade", {
        data: { ticker: "AAPL", side: "buy", quantity: 1 },
      });
      expect(trade.status(), await trade.text()).toBe(200);
    } finally {
      await first.dispose();
    }

    // --- down without removing volumes: the container goes, the volume stays ---
    const down = compose(dir, ["down"], ENV);
    expect(down.status, down.stderr).toBe(0);
    expect(containerExists(CONTAINER)).toBe(false);
    expect(volumeExists(VOLUME)).toBe(true);

    // --- up again: the same volume, the same data ---
    const again = compose(dir, ["up", "-d", "--no-build"], ENV);
    expect(again.status, again.stderr).toBe(0);
    await waitForHealth(BASE, 60_000);
    const second = await api();
    try {
      const portfolio = await (await second.get("/api/portfolio")).json();
      const aapl = portfolio.positions.filter((p: { ticker: string }) => p.ticker === "AAPL");
      expect(aapl.map((p: { quantity: number }) => p.quantity)).toEqual([1]);
    } finally {
      await second.dispose();
    }

    const last = compose(dir, ["down"], ENV);
    expect(last.status, last.stderr).toBe(0);
    expect(volumeExists(VOLUME)).toBe(true);
  } finally {
    compose(dir, ["down"], ENV);
    removeContainer(CONTAINER);
    removeVolume(VOLUME);
    removeLayout(dir);
  }
});
