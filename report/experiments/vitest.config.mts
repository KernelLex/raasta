import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig } from "vitest/config";

loadEnv({ path: ".env.local", quiet: true });

// Report experiments that render PDFs (@react-pdf needs the normal React build, not the react-server one).
// Run on purpose only: real model calls that cost money. See report/README.md.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": path.resolve(import.meta.dirname, "../../tests/stubs/server-only.ts") },
  },
  test: {
    environment: "node",
    include: ["report/experiments/**/*.exp.ts"],
    testTimeout: 3_600_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
