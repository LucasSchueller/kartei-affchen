import { describe, expect, it } from 'vitest';
import {
  gainedOutfit,
  OUTFIT_IDS,
  OUTFIT_STORAGE_KEY,
  outfitArt,
  outfitLevel,
  rankOf,
  readOutfit,
  writeOutfit,
} from './outfits.js';

describe('outfits', () => {
  it('come in the order of their levels, each with a new rank', () => {
    const levels = OUTFIT_IDS.map(outfitLevel);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(rankOf(1)).toBe(1);
    expect(rankOf(levels[0]!)).toBe(2);
    expect(rankOf(levels.at(-1)! - 1)).toBe(OUTFIT_IDS.length);
    expect(rankOf(levels.at(-1)!)).toBe(OUTFIT_IDS.length + 1);
  });

  it('offers the newest one when several levels are gained at once', () => {
    expect(gainedOutfit(1, 2)).toBe('flower');
    expect(gainedOutfit(1, 6)).toBe('headband');
    expect(gainedOutfit(6, 10)).toBeUndefined();
  });

  it('tilts with the head, except around the neck', () => {
    expect(outfitArt('crown', 'joy')).toContain('rotate(');
    expect(outfitArt('bow', 'joy')).not.toContain('rotate(');
  });

  it('stores the choice and ignores unknown values', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
    expect(readOutfit(storage)).toBeNull();
    expect(writeOutfit(storage, 'crown')).toBe(true);
    expect(readOutfit(storage)).toBe('crown');
    writeOutfit(storage, null);
    expect(readOutfit(storage)).toBeNull();
    data.set(OUTFIT_STORAGE_KEY, 'cape');
    expect(readOutfit(storage)).toBeNull();
    expect(writeOutfit(undefined, 'crown')).toBe(false);
  });
});
