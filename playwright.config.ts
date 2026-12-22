import { defineConfig, devices } from "@playwright/test";

/** Another server to test instead (e2e/fixtures.ts reads it too). */
const server = process.env.E2E_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  // Underscore-prefixed specs are throwaway debugging scripts, not part of
  // the suite — run one explicitly by path when it's wanted.
  testIgnore: "**/_*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: server,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "npx tsx server.ts",
    url: server,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
