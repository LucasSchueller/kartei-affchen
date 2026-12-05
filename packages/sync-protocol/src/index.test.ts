import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@kartei/sync-protocol', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/sync-protocol');
  });
});
