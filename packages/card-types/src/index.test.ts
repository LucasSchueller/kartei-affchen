import { describe, expect, it } from 'vitest';
import { packageName } from './index.js';

describe('@kartei/card-types', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/card-types');
  });
});
