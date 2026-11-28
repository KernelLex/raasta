import { config as loadEnv } from "dotenv";
import { defineConfig, devices } from "@playwright/test";

loadEnv({ path: ".env.local", quiet: true });

// End-to-end tests against the dev server (`pnpm test:e2e`). Uses the real Supabase project with synthetic users.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  // The dev server compiles routes/actions on first use while several workers hit it at once.
  expect: { timeout: 10_000 },
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "pnpm dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
});
