// test/packaging/scripts.spec.ts
/**
 * PKG-03: the real scripts/start_mac.sh and scripts/stop_mac.sh, run from a temporary copy of the
 * repo layout with throwaway names (PLAN.md §11 "Start/Stop Scripts").
 *
 * The copy holds only the two scripts and the env template, so the env file the start script
 * creates is the copy's own blank one. The copy is its own git repository, so its HEAD differs
 * from the image's revision label and the stale-image warning runs for real.
 */
import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { docker, waitForHealth } from "../support/helpers";
import {
  containerExists,
  inspect,
  removeContainer,
  removeLayout,
  removeVolume,
  runScript,
  tempLayout,
  volumeExists,
} from "../support/packaging";

const CONTAINER = "finally-e2e-script";
const VOLUME = "finally-e2e-script-data";
const PORT = 8004;
const ENV = {
  FINALLY_IMAGE: "finally:e2e",
  FINALLY_CONTAINER: CONTAINER,
  FINALLY_VOLUME: VOLUME,
  FINALLY_PORT: String(PORT),
};
const START = "scripts/start_mac.sh";
const STOP = "scripts/stop_mac.sh";

test.describe("macOS/Linux start and stop scripts", () => {
  test.skip(process.platform === "win32", "the bash scripts are for macOS and Linux hosts");

  let dir = "";

  test.beforeEach(() => {
    removeContainer(CONTAINER);
    removeVolume(VOLUME);
    dir = tempLayout([START, STOP, ".env.example"], { gitInit: true });
  });

  test.afterEach(() => {
    removeContainer(CONTAINER);
    removeVolume(VOLUME);
    if (dir) removeLayout(dir);
    dir = "";
  });

  test("start, start again, stop and stop again", async () => {
    const envFile = path.join(dir, ".env");
    expect(fs.existsSync(envFile)).toBe(false);

    // --- first start: creates the env file, warns about the stale image, publishes on loopback ---
    const first = runScript(dir, START, ["--no-open"], ENV);
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain(`http://localhost:${PORT}`);
    expect(first.stderr).toContain("--build");
    expect(fs.statSync(envFile).mode & 0o777).toBe(0o600);
    expect(docker(["port", CONTAINER, "8000"])).toBe(`127.0.0.1:${PORT}`);

    const container = inspect("container", CONTAINER);
    const mounts = container.Mounts as { Type: string; Name: string; Destination: string }[];
    expect(mounts).toContainEqual(
      expect.objectContaining({ Type: "volume", Name: VOLUME, Destination: "/app/db" }),
    );
    expect(container.Config.StopTimeout).toBe(10);
    await waitForHealth(`http://127.0.0.1:${PORT}`, 10_000);

    // --- second start: a no-op that keeps the existing env file ---
    fs.appendFileSync(envFile, "# packaging spec marker\n");
    const again = runScript(dir, START, ["--no-open"], ENV);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain("already running");
    expect(docker(["ps", "-a", "-q", "--filter", `name=^${CONTAINER}$`]).split("\n")).toHaveLength(
      1,
    );
    expect(fs.readFileSync(envFile, "utf8")).toContain("# packaging spec marker");

    // --- stop: the container goes, the volume stays ---
    const stop = runScript(dir, STOP, [], ENV);
    expect(stop.status, stop.stderr).toBe(0);
    expect(stop.stdout).toContain("FinAlly stopped");
    expect(containerExists(CONTAINER)).toBe(false);
    expect(volumeExists(VOLUME)).toBe(true);

    // --- second stop: a clean no-op ---
    const stopAgain = runScript(dir, STOP, [], ENV);
    expect(stopAgain.status, stopAgain.stderr).toBe(0);
    expect(stopAgain.stdout).toContain("not running");
    expect(volumeExists(VOLUME)).toBe(true);
  });

  test("an unknown option is a usage error that changes nothing", () => {
    const bogus = runScript(dir, START, ["--bogus"], ENV);
    expect(bogus.status).toBe(2);
    expect(bogus.stderr).toContain("Unknown option: --bogus");
    expect(fs.existsSync(path.join(dir, ".env"))).toBe(false);
    expect(containerExists(CONTAINER)).toBe(false);
  });
});
