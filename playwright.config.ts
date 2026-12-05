import { defineConfig, devices } from '@playwright/test';

// With E2E_BASE_URL set (smoke test against a running image) no web server is started.
// Otherwise the built web app is served with `vite preview` (run `pnpm build` first).
const externalBaseUrl = process.env['E2E_BASE_URL'];
const previewPort = 4173;
const chromiumPath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  // smoke.spec.ts needs the server image (/gesund, /api), so it only runs with E2E_BASE_URL.
  ...(externalBaseUrl ? {} : { testIgnore: 'smoke.spec.ts' }),
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  use: { baseURL: externalBaseUrl ?? `http://127.0.0.1:${previewPort}` },
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: `pnpm --filter @kartei/web exec vite preview --host 127.0.0.1 --port ${previewPort} --strictPort --bypass-lock`,
          url: `http://127.0.0.1:${previewPort}`,
          reuseExistingServer: !process.env['CI'],
        },
      }),
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
  ],
});
