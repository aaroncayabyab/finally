// frontend/vitest.config.mts
// Unit and component tests run in jsdom with the @/* alias and a fixed UTC timezone.
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    env: { TZ: "UTC" },
  },
});
