import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@kartei/server', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/server');
  });
});
