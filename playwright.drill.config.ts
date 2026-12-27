import { defineConfig, devices } from '@playwright/test';

// Restore drill against real containers (scripts/restore-drill.sh). Not part of `pnpm test:e2e`:
// the spec destroys and rebuilds the server while two browsers keep running.
const chromiumPath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'restore.drill.ts',
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:3000',
    ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
  },
});
