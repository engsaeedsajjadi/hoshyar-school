import { defineConfig, devices } from "@playwright/test";
/** Real-browser tests. They use a running app: E2E_BASE_URL, E2E_ADMIN_USER and E2E_ADMIN_PASSWORD (see docs/testing.md). */
export default defineConfig({
  testDir: "tests/browser", timeout: 90_000, fullyParallel: false, workers: 1, reporter: [["list"]],
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000", locale: "fa-IR", channel: process.env.E2E_CHANNEL || undefined /* "chrome": the installed Google Chrome */, timezoneId: "Asia/Tehran", trace: "retain-on-failure" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }, { name: "phone", use: { ...devices["Pixel 7"] } }],
});
