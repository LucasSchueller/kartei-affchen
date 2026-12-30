import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';
import { workboxOptions } from './src/workbox';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const native = JSON.parse(
  readFileSync(new URL('../mobile/native.json', import.meta.url), 'utf8'),
) as { level: number };

/**
 * Workers have no `document`. Vite resolves the `browser` condition for workers too, and the
 * browser build of `decode-named-character-reference` (micromark, via card types) decodes entities
 * with a DOM element at import time. In workers the table-based build is used instead.
 */
const workerSafeEntities: Plugin = {
  name: 'kartei-worker-safe-entities',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (source !== 'decode-named-character-reference') return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved
      ? { ...resolved, id: resolved.id.replace(/index\.dom\.js$/, 'index.js') }
      : null;
  },
};

/** `vite build --mode app`: the files for the packaged app (apps/mobile, ADR 0028). */
const appBuild = (serverUrl: string): Plugin => ({
  name: 'kartei-app',
  // What these files are, for the self-update (ADR 0043). The app reads the copy it ships with.
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'stand.json',
      source: JSON.stringify({ version: pkg.version, native: native.level, server: serverUrl }),
    });
  },
  // The server's policy (apps/server/src/security.ts) as a tag: the app loads its files locally.
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        // iOS serves the app from its own scheme, which not every WebKit counts as 'self'.
        content: [
          "default-src 'self' capacitor://localhost",
          "script-src 'self' capacitor://localhost 'wasm-unsafe-eval'",
          "style-src 'self' capacitor://localhost 'unsafe-inline'",
          "img-src 'self' capacitor://localhost data: blob:",
          "media-src 'self' capacitor://localhost blob:",
          `connect-src 'self' capacitor://localhost ${serverUrl}`,
          "worker-src 'self' capacitor://localhost blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; '),
      },
    },
  ],
});

export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  const serverUrl = app
    ? new URL(process.env['KARTEI_SERVER_URL'] ?? 'https://kartei.amoplex.de').origin
    : '';
  return {
    define: {
      __APP_SHELL__: JSON.stringify(app),
      __SERVER_URL__: JSON.stringify(serverUrl),
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(app ? [appBuild(serverUrl)] : []),
      VitePWA({
        disable: app,
        // "prompt": a new service worker waits until the app asks the user to reload.
        registerType: 'prompt',
        manifest: {
          name: 'Kartei-Äffchen',
          short_name: 'Äffchen',
          description: 'Karteikarten lernen, auch ohne Netz.',
          id: '/',
          lang: 'de',
          categories: ['education'],
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'any',
          // Token bg.top (light), so the splash screen fades into the app.
          background_color: '#CDE8FF',
          theme_color: '#CDE8FF',
          icons: [
            { src: 'aeffchen-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'aeffchen-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'aeffchen-randlos-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
          ],
        },
        workbox: workboxOptions,
      }),
    ],
    build: {
      outDir: app ? 'dist-app' : 'dist',
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            // On its own it stays cached over an update, and the start file stays below the
            // 2 MiB a precached file may have: a bigger one would be missing offline.
            groups: [
              {
                name: 'vendor',
                test: /node_modules[\\/](react|react-dom|scheduler|@tanstack|i18next|react-i18next|dexie)[\\/]/,
              },
            ],
          },
        },
      },
    },
    worker: { format: 'es', plugins: () => [workerSafeEntities] },
    test: {
      environment: 'jsdom',
      setupFiles: ['./vitest.setup.ts'],
      testTimeout: 15000,
      include: ['src/**/*.test.{ts,tsx}'],
      exclude: ['src/**/*.integration.test.{ts,tsx}', '**/node_modules/**', '**/dist/**'],
    },
  };
});
