import { defineConfig } from "@playwright/test";

const localRealtime = process.env.WHO_KNOWS_LOCAL_REALTIME === "1";
const baseURL = localRealtime ? "http://127.0.0.1:3197" : "http://127.0.0.1:3100";

export default defineConfig({
  use: {
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
    baseURL,
  },
  testDir: "./tests/e2e",
  webServer: {
    command: localRealtime
      ? "npm run build && npm run start -- --hostname 127.0.0.1 --port 3197"
      : "pnpm dev --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: !localRealtime && !process.env.CI,
  },
});
