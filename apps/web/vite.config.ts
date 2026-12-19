import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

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

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": a new service worker waits until the app asks the user to reload.
      registerType: 'prompt',
      manifest: {
        name: 'Kartei-Äffchen',
        short_name: 'Äffchen',
        description: 'Karteikarten lernen, auch offline.',
        id: '/',
        lang: 'de',
        categories: ['education'],
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#fffbeb',
        theme_color: '#b45309',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/gesund(\/|$)/, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: { outDir: 'dist', emptyOutDir: true },
  worker: { format: 'es', plugins: () => [workerSafeEntities] },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 15000,
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/**/*.integration.test.{ts,tsx}', '**/node_modules/**', '**/dist/**'],
  },
});
