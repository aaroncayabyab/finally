// test/global-teardown.ts
/**
 * Force-remove the two containers global setup started, and nothing else.
 *
 * No volumes are involved (the main suite mounts none) and no other Docker resource is cleaned
 * up. Set E2E_KEEP=1 to leave the containers running for debugging.
 */
import { assertThrowaway, docker, E2E_CONTAINER, NOKEY_CONTAINER } from "./support/helpers";

export default async function globalTeardown(): Promise<void> {
  if (process.env.E2E_KEEP === "1") return;
  for (const name of [E2E_CONTAINER, NOKEY_CONTAINER]) {
    assertThrowaway(name);
    docker(["rm", "-f", name], { allowFail: true });
  }
}
