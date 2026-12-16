// test/support/packaging.ts
/**
 * Support for the opt-in packaging project (PLAN.md §11): temporary repo layouts, the real start
 * scripts and compose file run with an explicit environment, and guarded cleanup.
 *
 * Every Docker resource these specs create is named finally-e2e*, and every removal checks that
 * first, so a cleanup bug cannot reach the user's own container, volume or image (T-04-20). The
 * scripts and compose run only from temporary copies, never from the repo root, so the project's
 * env file (and the key in it) never reaches a test container or a log (T-04-22).
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { type APIRequestContext, request } from "@playwright/test";

import { assertTestPort, assertThrowaway, docker, REPO_ROOT } from "./helpers";

// --- names ---

export const COMPOSE_PROJECT = "finally-e2e-compose";

/** The only extra image tag the packaging project may create, and so the only one it removes. */
export const PERSIST_IMAGE = "finally:e2e-persist";

// --- temporary layouts ---

/**
 * Copy repo-relative files into a new finally-e2e-* temp directory at the same relative paths.
 *
 * Shell scripts keep their execute bit. With gitInit the copy becomes its own repository with one
 * empty commit, so `git rev-parse HEAD` inside it gives a commit the image was not built from.
 */
export function tempLayout(files: string[], opts: { gitInit?: boolean } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "finally-e2e-"));
  for (const rel of files) {
    const src = path.join(REPO_ROOT, rel);
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    if (rel.endsWith(".sh")) fs.chmodSync(dest, 0o755);
  }
  if (opts.gitInit) {
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    git(["init", "-q"]);
    git([
      "-c",
      "user.name=FinAlly E2E",
      "-c",
      "user.email=e2e@finally.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "packaging spec layout",
    ]);
  }
  return dir;
}

/** Remove a directory created by tempLayout, and refuse anything else. */
export function removeLayout(dir: string): void {
  const base = path.basename(dir);
  if (path.dirname(dir) !== path.resolve(os.tmpdir()) || !base.startsWith("finally-e2e-")) {
    throw new Error(`Refusing to remove "${dir}": not a packaging temp layout`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

// --- running scripts and compose ---

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** process.env with every FINALLY_* variable removed, then the overrides added. */
function explicitEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("FINALLY_")) delete env[key];
  }
  return { ...env, ...overrides };
}

/** Throw unless every name override points at a throwaway resource on a test port. */
function assertOverrides(overrides: Record<string, string>): void {
  for (const key of ["FINALLY_CONTAINER", "FINALLY_VOLUME"]) {
    const value = overrides[key];
    if (value === undefined) throw new Error(`${key} must be set for packaging runs`);
    assertThrowaway(value);
  }
  const image = overrides.FINALLY_IMAGE;
  if (image === undefined || !image.startsWith("finally:e2e")) {
    throw new Error("FINALLY_IMAGE must be a finally:e2e* tag for packaging runs");
  }
  assertTestPort(Number(overrides.FINALLY_PORT));
}

function run(cmd: string, args: string[], cwd: string, overrides: Record<string, string>): RunResult {
  assertOverrides(overrides);
  const res = spawnSync(cmd, args, {
    cwd,
    env: explicitEnv(overrides),
    encoding: "utf8",
    timeout: 240_000,
  });
  if (res.error) throw res.error;
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

/** Run `bash <dir>/<script> ...args` from the layout, with an explicit environment. */
export function runScript(
  dir: string,
  script: string,
  args: string[],
  overrides: Record<string, string>,
): RunResult {
  return run("bash", [path.join(dir, script), ...args], dir, overrides);
}

/** Run docker compose on the layout's compose file under the finally-e2e-compose project. */
export function compose(dir: string, args: string[], overrides: Record<string, string>): RunResult {
  return run(
    "docker",
    [
      "compose",
      "-f",
      path.join(dir, "docker-compose.yml"),
      "--project-directory",
      dir,
      "-p",
      COMPOSE_PROJECT,
      ...args,
    ],
    dir,
    overrides,
  );
}

// --- guarded cleanup ---

/** Force-remove a finally-e2e* container; missing is fine. */
export function removeContainer(name: string): void {
  assertThrowaway(name);
  docker(["rm", "-f", name], { allowFail: true });
}

/** Remove a finally-e2e* volume; missing is fine. */
export function removeVolume(name: string): void {
  assertThrowaway(name);
  docker(["volume", "rm", name], { allowFail: true });
}

/** Remove the extra persistence tag, and nothing else. */
export function removeImage(ref: string): void {
  if (ref !== PERSIST_IMAGE) {
    throw new Error(`Refusing to remove image "${ref}": only ${PERSIST_IMAGE} may be removed`);
  }
  docker(["image", "rm", ref], { allowFail: true });
}

// --- docker inspection ---

/** True when a container with exactly this name exists (running or not). */
export function containerExists(name: string): boolean {
  return docker(["ps", "-a", "-q", "--filter", `name=^${name}$`]) !== "";
}

/** True when a volume with exactly this name exists. */
export function volumeExists(name: string): boolean {
  try {
    execFileSync("docker", ["volume", "inspect", name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Parsed `docker inspect` of one container or image. */
export function inspect(kind: "container" | "image", ref: string): Record<string, any> {
  const parsed = JSON.parse(docker([kind, "inspect", ref])) as Record<string, any>[];
  return parsed[0];
}

/** Poll until the container's Docker health status is healthy, or throw. */
export async function waitForHealthy(name: string, timeoutMs = 30_000): Promise<number> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < timeoutMs) {
    last = docker(["inspect", "-f", "{{if .State.Health}}{{.State.Health.Status}}{{end}}", name], {
      allowFail: true,
    });
    if (last === "healthy") return Date.now() - started;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${name} not healthy after ${timeoutMs} ms (last status: "${last || "none"}")`);
}

/** Container logs, stdout and stderr together (uvicorn logs to stderr). */
export function containerLogs(name: string): string {
  const res = spawnSync("docker", ["logs", name], { encoding: "utf8" });
  return `${res.stdout ?? ""}${res.stderr ?? ""}`;
}

/** Run `docker stop -t 10` and return how long it took, in milliseconds. */
export function timedStop(name: string): number {
  assertThrowaway(name);
  const started = Date.now();
  docker(["stop", "-t", "10", name]);
  return Date.now() - started;
}

// --- API ---

/** An API request context for a container published on 127.0.0.1:<port>. */
export function apiAt(port: number): () => Promise<APIRequestContext> {
  assertTestPort(port);
  return () => request.newContext({ baseURL: `http://127.0.0.1:${port}` });
}
