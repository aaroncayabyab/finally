import path from "node:path";
import type { NextConfig } from "next";

// Production builds are a static export (frontend/out) served by FastAPI on the
// same origin. `rewrites` are not allowed with `output: "export"`, so the dev
// proxy to the local backend is only added for `next dev`.
const isDev = process.env.NODE_ENV === "development";
const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(isDev
    ? {
        async rewrites() {
          return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
        },
      }
    : { output: "export" as const }),
};

export default nextConfig;
