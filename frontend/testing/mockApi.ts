// frontend/testing/mockApi.ts
// A fetch stub keyed by "METHOD /path" that answers with real Response objects. Unknown routes
// get the backend's JSON 404 ({"detail": "Not Found"}, backend/app/api/errors.py).
import { vi } from "vitest";

export type MockResponse = { status: number; body?: unknown };
export type MockRoute = MockResponse | ((body: unknown) => MockResponse);
export type MockCall = { method: string; path: string; body: unknown };

function respond({ status, body }: MockResponse): Response {
  if (status === 204) return new Response(null, { status });
  return new Response(JSON.stringify(body ?? null), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseBody(raw: BodyInit | null | undefined): unknown {
  if (typeof raw !== "string") return raw ?? null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function mockApi(routes: Record<string, MockRoute>): { calls: MockCall[] } {
  const calls: MockCall[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, "http://localhost").pathname;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = parseBody(init?.body);
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`];
    if (!route) return respond({ status: 404, body: { detail: "Not Found" } });
    return respond(typeof route === "function" ? route(body) : route);
  });
  vi.stubGlobal("fetch", fetchStub);
  return { calls };
}
