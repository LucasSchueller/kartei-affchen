import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@kartei/sync-client', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/sync-client');
  });
});
