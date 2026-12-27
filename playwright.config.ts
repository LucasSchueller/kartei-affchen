import { defineConfig, devices } from '@playwright/test';

// With E2E_BASE_URL set (smoke test against a running image) no web server is started.
// Otherwise the built web app is served with `vite preview` (run `pnpm build` first).
const externalBaseUrl = process.env['E2E_BASE_URL'];
const previewPort = 4173;
const chromiumPath = process.env['PLAYWRIGHT_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  // smoke.spec.ts, konten.spec.ts, passkeys.spec.ts and konnektor.spec.ts need the server image (/gesund, /api,
  // accounts), so they only run with E2E_BASE_URL.
  ...(externalBaseUrl
    ? {}
    : { testIgnore: ['smoke.spec.ts', 'konten.spec.ts', 'passkeys.spec.ts', 'konnektor.spec.ts'] }),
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
    {
      // iPad Air in landscape with touch (Chromium emulation, no WebKit). Only the image occlusion
      // specs run here: they are the part of the app that is drawn and zoomed with fingers.
      // The Desktop Chrome user agent is kept on purpose, so the iOS install hint stays away.
      name: 'ipad',
      testMatch: '**/bildverdeckung*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1180, height: 820 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
    // WebKit (Safari engine) only on request: E2E_WEBKIT=1 after `playwright install webkit`.
    // Covers encoding in a worker without a WebP encoder (plan M4 F9). Not part of CI.
    ...(process.env['E2E_WEBKIT']
      ? [
          {
            name: 'webkit',
            testMatch: '**/medien-worker.spec.ts',
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : []),
  ],
});
