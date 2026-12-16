// test/packaging/image.spec.ts
/**
 * PKG-01: the finally:e2e image holds only what the runtime needs, is configured for one worker
 * with a graceful-shutdown backstop, reports healthy, and stops quickly with an SSE client
 * connected (PLAN.md §11).
 */
import { expect, test } from "@playwright/test";

import {
  docker,
  E2E_CONTAINER,
  E2E_IMAGE,
  gitSha,
  publishLoopback,
  waitForHealth,
} from "../support/helpers";
import {
  containerLogs,
  inspect,
  removeContainer,
  timedStop,
  waitForHealthy,
} from "../support/packaging";

const STOP_CONTAINER = "finally-e2e-stop";
const STOP_PORT = 8007;

// Runs inside the image: no env file, no build stage, the export present, no node_modules,
// database or env file under /app, and the dev-only rich package not importable.
const AUDIT = [
  "test ! -e /app/.env",
  "test ! -e /frontend",
  "test -f /app/static/index.html",
  "test -d /app/db",
  'test -z "$(find /app -name node_modules -o -name "*.db" -o -name ".env")"',
  '! python -c "import rich" 2>/dev/null',
  "echo AUDIT OK",
].join(" && ");

test("the image holds no env file, node_modules, database or dev-only package", () => {
  const out = docker(["run", "--rm", "--entrypoint", "sh", E2E_IMAGE, "-c", AUDIT]);
  expect(out).toContain("AUDIT OK");
});

test("the image runs one worker with the shutdown backstop and carries the HEAD label", () => {
  const config = inspect("image", E2E_IMAGE).Config;

  const cmd: string[] = config.Cmd;
  expect(cmd).toContain("--workers");
  expect(cmd[cmd.indexOf("--workers") + 1]).toBe("1");
  expect(cmd).toContain("--timeout-graceful-shutdown");
  expect(cmd[cmd.indexOf("--timeout-graceful-shutdown") + 1]).toBe("5");

  const env: string[] = config.Env;
  expect(env).toContain("FINALLY_DB_PATH=/app/db/finally.db");
  expect(env).toContain("LITELLM_MODE=PRODUCTION");
  expect(env).toContain("LITELLM_LOCAL_MODEL_COST_MAP=True");

  expect(config.Volumes ?? null).toBeNull(); // no VOLUME: volume-less runs leave nothing behind
  expect(Object.keys(config.ExposedPorts ?? {})).toContain("8000/tcp");
  expect(config.Healthcheck).toBeTruthy();
  expect(config.Healthcheck.Test.length).toBeGreaterThan(0);
  expect(config.Labels["org.opencontainers.image.revision"]).toBe(gitSha());
});

test("the harness container reports healthy within 30 s", async () => {
  await waitForHealthy(E2E_CONTAINER, 30_000);
});

test("docker stop ends an open SSE stream and finishes within 3 s", async () => {
  removeContainer(STOP_CONTAINER); // a leftover from an interrupted run would hold the port
  const abort = new AbortController();
  try {
    docker([
      "run",
      "-d",
      "--name",
      STOP_CONTAINER,
      "--publish",
      publishLoopback(STOP_PORT),
      "-e",
      "LLM_MOCK=true",
      "--stop-timeout",
      "10",
      E2E_IMAGE,
    ]);
    const base = `http://127.0.0.1:${STOP_PORT}`;
    await waitForHealth(base, 60_000);

    // A real streaming client, held open until the server ends the stream.
    const res = await fetch(`${base}/api/stream/prices`, { signal: abort.signal });
    expect(res.status).toBe(200);
    const reader = res.body!.getReader();
    // The stream opens with a retry: line; wait for the first full-state data event.
    const decoder = new TextDecoder();
    let received = "";
    while (!received.includes("data: ")) {
      const chunk = await reader.read();
      expect(chunk.done, `stream ended before a data event: ${received}`).toBe(false);
      received += decoder.decode(chunk.value, { stream: true });
    }
    expect(received).toContain('data: {"prices":');
    const drained = (async () => {
      try {
        while (!(await reader.read()).done) {
          // keep reading until the server closes the stream
        }
      } catch {
        // the abort in finally, or a reset connection, also ends the read
      }
    })();

    const stopMs = timedStop(STOP_CONTAINER);
    await drained;

    const exitCode = docker(["inspect", "-f", "{{.State.ExitCode}}", STOP_CONTAINER]);
    const logs = containerLogs(STOP_CONTAINER);
    test.info().annotations.push({ type: "stop", description: `${stopMs} ms, exit ${exitCode}` });

    expect(stopMs).toBeLessThanOrEqual(3000);
    expect(exitCode).not.toBe("137");
    expect(logs).toContain("Application shutdown complete");
    expect(logs).not.toContain("timeout graceful shutdown exceeded");
  } finally {
    abort.abort();
    removeContainer(STOP_CONTAINER);
  }
});
