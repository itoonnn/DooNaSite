import { defineConfig } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: 1,
  // The local native stack is slow under a full run; give UI updates time.
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1",
    url: "http://127.0.0.1:3000/auth/login",
    reuseExistingServer: false,
    // End-to-end runs exercise translation with the mock provider only.
    env: { TRANSLATOR: "mock" },
  },
});

