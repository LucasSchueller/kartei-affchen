import { describe, expect, it } from 'vitest';
import { workboxOptions } from './workbox';

describe('service worker config', () => {
  const rule = workboxOptions.runtimeCaching[0]!;
  const matches = (path: string): boolean =>
    rule.urlPattern({ url: new URL(`https://app.test${path}`) });

  it('never caches media and sync requests', () => {
    expect(rule.handler).toBe('NetworkOnly');
    expect(matches('/api/media/abc123')).toBe(true);
    expect(matches('/api/media/uploads/abc123')).toBe(true);
    expect(matches('/api/sync/pull')).toBe(true);
    expect(matches('/assets/app.js')).toBe(false);
  });

  it('leaves the link preview out of the offline copy', () => {
    expect(workboxOptions.globIgnores).toContain('vorschau.png');
  });

  it('does not answer API navigations with the app shell and precaches no API path', () => {
    const deny = workboxOptions.navigateFallbackDenylist;
    expect(deny.some((r) => r.test('/api/media/abc'))).toBe(true);
    expect(deny.some((r) => r.test('/api/sync/pull'))).toBe(true);
    expect(workboxOptions.globPatterns.join()).not.toContain('api');
  });
});
