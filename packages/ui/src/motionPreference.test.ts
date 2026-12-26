import { describe, expect, it } from 'vitest';
import {
  MOTION_STORAGE_KEY,
  applyMotionEnabled,
  readMotionEnabled,
  writeMotionEnabled,
} from './index.js';

describe('animation setting', () => {
  it('is on by default and stays usable when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readMotionEnabled(undefined)).toBe(true);
    expect(readMotionEnabled(blocked)).toBe(true);
    expect(writeMotionEnabled(blocked, false)).toBe(false);
  });

  it('remembers the choice and marks the root element only when off', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
    const attributes = new Map<string, string>();
    const root = {
      setAttribute: (k: string, v: string) => void attributes.set(k, v),
      removeAttribute: (k: string) => void attributes.delete(k),
    };
    writeMotionEnabled(storage, false);
    expect(map.get(MOTION_STORAGE_KEY)).toBe('off');
    applyMotionEnabled(root, readMotionEnabled(storage));
    expect(attributes.get('data-motion')).toBe('off');
    writeMotionEnabled(storage, true);
    applyMotionEnabled(root, readMotionEnabled(storage));
    expect(attributes.has('data-motion')).toBe(false);
  });
});
