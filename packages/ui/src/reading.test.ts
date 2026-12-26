import { describe, expect, it } from 'vitest';
import {
  applyReadingPreference,
  readReadingPreference,
  themeCss,
  writeReadingPreference,
} from './index.js';

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('reading settings', () => {
  it('stores the choice and falls back to normal for anything unusable', () => {
    const storage = memory();
    expect(readReadingPreference(storage)).toEqual({ textSize: 'normal', lineSpacing: 'normal' });
    expect(writeReadingPreference(storage, { textSize: 'xlarge', lineSpacing: 'wide' })).toBe(true);
    expect(readReadingPreference(storage)).toEqual({ textSize: 'xlarge', lineSpacing: 'wide' });
    storage.setItem('kartei.textSize', 'huge');
    expect(readReadingPreference(storage).textSize).toBe('normal');
    const blocked = {
      getItem: (): string => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readReadingPreference(blocked).textSize).toBe('normal');
    expect(writeReadingPreference(blocked, { textSize: 'large', lineSpacing: 'wide' })).toBe(false);
    expect(writeReadingPreference(undefined, { textSize: 'large', lineSpacing: 'wide' })).toBe(
      false,
    );
  });

  it('sets the root attributes and removes them for normal', () => {
    const attributes = new Map<string, string>();
    const root = {
      setAttribute: (name: string, value: string) => void attributes.set(name, value),
      removeAttribute: (name: string) => void attributes.delete(name),
    };
    applyReadingPreference(root, { textSize: 'large', lineSpacing: 'xwide' });
    expect([...attributes]).toEqual([
      ['data-text-size', 'large'],
      ['data-line-spacing', 'xwide'],
    ]);
    applyReadingPreference(root, { textSize: 'normal', lineSpacing: 'normal' });
    expect(attributes.size).toBe(0);
  });

  it('generates the CSS variables from the tokens', () => {
    const css = themeCss();
    expect(css).toContain('--ka-reading-scale: 1;');
    expect(css).toMatch(/:root\[data-text-size='xlarge'\] \{\s*--ka-reading-scale: 1.3;/);
    expect(css).toMatch(/:root\[data-line-spacing='wide'\] \{\s*--ka-reading-line-height: 1.75;/);
  });
});
