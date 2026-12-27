import { describe, expect, it } from 'vitest';
import {
  gainedOutfit,
  OUTFIT_IDS,
  OUTFIT_STORAGE_KEY,
  outfitArt,
  outfitLevel,
  readOutfit,
  writeOutfit,
} from './outfits.js';

describe('outfits', () => {
  it('come one per level from level 2 on', () => {
    expect(OUTFIT_IDS.map(outfitLevel)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('offers the newest one when several levels are gained at once', () => {
    expect(gainedOutfit(1, 2)).toBe('flower');
    expect(gainedOutfit(1, 4)).toBe('headband');
    expect(gainedOutfit(4, 4)).toBeUndefined();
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
