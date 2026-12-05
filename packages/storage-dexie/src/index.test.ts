import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@kartei/storage-dexie', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/storage-dexie');
  });
});
