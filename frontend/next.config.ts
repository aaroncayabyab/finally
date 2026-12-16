// frontend/next.config.ts
// Two shapes, chosen by NODE_ENV (PLAN.md §3, §11):
// - build: a static export in out/, served by FastAPI (backend/app/main.py resolve_static_dir)
// - dev: `next dev` proxies /api/* to the backend, so the browser stays on one origin.
// Never combine `output: "export"` with rewrites in one shape: Next errors in dev.
// Cache Components and Partial Prefetching (scaffold defaults) are not supported with
// static exports, so neither shape enables them.
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Read only here, on the server side of the dev proxy; never compiled into the bundle.
const apiOrigin = process.env.FINALLY_API_ORIGIN ?? "http://127.0.0.1:8000";

const turbopack: NextConfig["turbopack"] = {
  rules: {
    "*.css": {
      loaders: ["@tailwindcss/turbopack"],
      as: "*.css",
    },
  },
};

const nextConfig: NextConfig = isDev
  ? {
      turbopack,
      // gzip buffers the proxied SSE stream, so prices would arrive in bursts or not at all.
      compress: false,
      // The dev proxy cuts a request at 30 s by default, before the backend's own 30 s LLM
      // timeout can answer with its 504, so a slow chat reply showed the network error instead
      // (03-RESEARCH Pitfall 10). 60 s lets the 504 through; the client gives up at 45 s.
      experimental: { proxyTimeout: 60_000 },
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }];
      },
    }
  : {
      turbopack,
      output: "export",
      images: { unoptimized: true },
    };

export default nextConfig;
