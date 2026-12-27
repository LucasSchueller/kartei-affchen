/**
 * Workbox options of the service worker. Imported by `vite.config.ts` and checked by a test.
 * Only the app shell is precached. `/api/*` (sync, media, accounts) is never answered from a
 * cache: media bytes live once in Dexie (`mediaBlobs`, ADR 0018 section 6), and sync answers
 * must always be fresh. The explicit `NetworkOnly` rule keeps this true if a catch-all runtime
 * rule is ever added.
 */
export const workboxOptions = {
  globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}', 'icon-lizenzen.txt'],
  // Only messengers load the link preview, no device needs it offline.
  globIgnores: ['vorschau.png'],
  navigateFallback: 'index.html',
  navigateFallbackDenylist: [
    /^\/api(\/|$)/,
    /^\/gesund(\/|$)/,
    /^\/\.well-known\//,
    /^\/robots\.txt$/,
  ],
  cleanupOutdatedCaches: true,
  runtimeCaching: [
    {
      urlPattern: ({ url }: { url: URL }) =>
        url.pathname.startsWith('/api/media/') || url.pathname.startsWith('/api/sync/'),
      handler: 'NetworkOnly' as const,
    },
  ],
};
