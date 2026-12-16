// test/global-setup.ts
/**
 * Build finally:e2e and start the two throwaway containers the suite runs against.
 *
 * finally-e2e gets only LLM_MOCK=true and finally-e2e-nokey gets no environment at all: neither
 * sees the repo's env file or any API key, and neither mounts a volume, so every run starts from a
 * fresh database and the user's account is never touched (PLAN.md §12, RESEARCH Pattern 7).
 */
import {
  assertTestPort,
  assertThrowaway,
  BASE_URL,
  docker,
  E2E_CONTAINER,
  E2E_IMAGE,
  E2E_PORT,
  gitSha,
  NOKEY_CONTAINER,
  NOKEY_PORT,
  NOKEY_URL,
  publishLoopback,
  REPO_ROOT,
  waitForHealth,
} from "./support/helpers";

export default async function globalSetup(): Promise<void> {
  // Guards first: nothing below may run against the user's port or container names.
  assertTestPort(E2E_PORT);
  assertTestPort(NOKEY_PORT);
  if (E2E_PORT === NOKEY_PORT) throw new Error("E2E_PORT and E2E_NOKEY_PORT must differ");
  assertThrowaway(E2E_CONTAINER);
  assertThrowaway(NOKEY_CONTAINER);

  if (process.env.E2E_SKIP_BUILD !== "1") {
    docker(["build", "--build-arg", `GIT_SHA=${gitSha()}`, "-t", E2E_IMAGE, REPO_ROOT], {
      inherit: true,
    });
  }

  // Leftovers from an interrupted run would hold the ports; remove only our own names.
  docker(["rm", "-f", E2E_CONTAINER], { allowFail: true });
  docker(["rm", "-f", NOKEY_CONTAINER], { allowFail: true });

  docker([
    "run",
    "-d",
    "--name",
    E2E_CONTAINER,
    "--publish",
    publishLoopback(E2E_PORT),
    "-e",
    "LLM_MOCK=true",
    "--stop-timeout",
    "10",
    E2E_IMAGE,
  ]);
  docker([
    "run",
    "-d",
    "--name",
    NOKEY_CONTAINER,
    "--publish",
    publishLoopback(NOKEY_PORT),
    "--stop-timeout",
    "10",
    E2E_IMAGE,
  ]);

  await Promise.all([waitForHealth(BASE_URL), waitForHealth(NOKEY_URL)]);

  // Specs that restart the server (SSE resilience) find the container here.
  process.env.E2E_CONTAINER = E2E_CONTAINER;
}
