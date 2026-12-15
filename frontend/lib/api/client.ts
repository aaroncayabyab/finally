// frontend/lib/api/client.ts
// Same-origin fetch wrapper over the backend's one error format, {"detail": "<string>"}
// (backend/app/api/errors.py). Paths are always relative, so requests never leave the origin.

export const NETWORK_ERROR =
  "Couldn't reach the server. Check that FinAlly is running and try again.";

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

/**
 * Fetch a relative `/api/*` path and return its JSON body, or null for a 204.
 * Throws ApiError: status 0 when the request never got a response, otherwise the HTTP status
 * with the server's `detail` (or NETWORK_ERROR when the body is not the JSON error shape,
 * such as the dev proxy's plain-text 500 while the backend is down).
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (!path.startsWith("/")) throw new Error(`apiFetch needs a same-origin path, got ${path}`);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR);
  }
  if (res.status === 204) return null;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detail =
      body !== null && typeof body === "object" && "detail" in body ? body.detail : undefined;
    throw new ApiError(res.status, typeof detail === "string" ? detail : NETWORK_ERROR);
  }
  return body as T;
}
