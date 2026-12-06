import { describe, expect, it } from 'vitest';
import { MASCOT_STORAGE_KEY, readMascotEnabled, writeMascotEnabled } from './mascot.js';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('mascot preference', () => {
  it('is on by default and without storage', () => {
    expect(readMascotEnabled(memoryStorage())).toBe(true);
    expect(readMascotEnabled(undefined)).toBe(true);
    expect(readMascotEnabled(memoryStorage({ [MASCOT_STORAGE_KEY]: 'garbage' }))).toBe(true);
  });

  it('stores and reads the choice', () => {
    const storage = memoryStorage();
    expect(writeMascotEnabled(storage, false)).toBe(true);
    expect(readMascotEnabled(storage)).toBe(false);
    expect(writeMascotEnabled(storage, true)).toBe(true);
    expect(readMascotEnabled(storage)).toBe(true);
  });

  it('survives blocked storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readMascotEnabled(blocked)).toBe(true);
    expect(writeMascotEnabled(blocked, false)).toBe(false);
    expect(writeMascotEnabled(undefined, false)).toBe(false);
  });
});
