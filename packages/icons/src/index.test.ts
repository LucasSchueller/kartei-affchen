import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PACK_IDS,
  SHARD_COUNTS,
  createIconIndex,
  formatIconRef,
  parseIconRef,
  shardOf,
  type IconIndexData,
} from './index.js';

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));
const index = createIconIndex(read('index.json') as IconIndexData);
const refs = (query: string) => {
  const { best, more } = index.search(query);
  return { best: best.map(formatIconRef), all: [...best, ...more].map(formatIconRef) };
};

describe('icon references', () => {
  it('tells pack icons from emojis and texts typed before', () => {
    expect(parseIconRef('hi:heart-organ')).toEqual({ pack: 'hi', name: 'heart-organ' });
    for (const text of ['🐒', 'EKG', 'xx:lungs', 'hi:', 'hi:<b>', 'hi:../a']) {
      expect(parseIconRef(text)).toBeNull();
    }
  });
});

describe('bundled packs', () => {
  it('has a safe drawing for every icon that can be found', () => {
    const files = new Map(
      PACK_IDS.flatMap((pack) =>
        Array.from({ length: SHARD_COUNTS[pack] }, (_, i) => [
          `${pack}-${i}`,
          read(`${pack}-${i}.json`) as Record<string, [number, number, string]>,
        ]),
      ),
    );
    expect(index.entries.length).toBeGreaterThan(3800);
    const broken = index.entries.filter((entry) => {
      const drawing = files.get(`${entry.pack}-${shardOf(entry)}`)?.[entry.name];
      return !drawing || !drawing[2] || /<script|\son\w+=|javascript:/i.test(drawing[2]);
    });
    expect(broken).toEqual([]);
  });
});

describe('search', () => {
  it.each([
    // German words, specialist terms and synonyms
    ['Atmung', 'hi:lungs'],
    ['Herzinfarkt', 'hi:cardiology'],
    ['Schlaganfall', 'hi:neurology'],
    ['Pharmakologie', 'hi:syringe'],
    ['Gyn', 'hi:pregnant'],
    ['RTW', 'fe:ambulance'],
    ['Mathe', 'ph:math-operations'],
    ['Vokabeln', 'ph:translate'],
    ['Führerschein', 'ph:traffic-sign'],
    // singular, plural and umlaut spellings
    ['Niere', 'hi:kidneys'],
    ['Notfälle', 'ph:siren'],
    ['Paediatrie', 'hi:pediatrics'],
    ['Äffchen', 'fe:monkey'],
    // compounds and typing errors
    ['Kindernotfälle', 'hi:pediatrics'],
    ['Skelet', 'hi:skeleton'],
    ['Tablete', 'hi:pill-1'],
    // English names and the emoji itself
    ['lungs', 'hi:lungs'],
    ['🐒', 'fe:monkey'],
    // several words
    ['Pfeil links', 'ph:arrow-left'],
  ])('finds a fitting icon for "%s"', (query, wanted) => {
    expect(refs(query).best).toContain(wanted);
  });

  it('puts the literal meaning first', () => {
    expect(refs('Recht').best.slice(0, 2)).toContain('hi:justice');
    expect(refs('Hund').best[0]).toBe('ph:dog');
  });

  it('still offers something related when nothing fits directly', () => {
    const { best, all } = refs('Herzrhythmusstörungen');
    expect(best).toEqual([]);
    expect(all).toContain('hi:cardiogram');
  });

  it('respects pack and category', () => {
    const { best, more } = index.search('Herz', { pack: 'fe', category: 'body' });
    expect(best.map(formatIconRef)).toContain('fe:anatomical-heart');
    for (const entry of [...best, ...more]) {
      expect(entry.pack).toBe('fe');
      expect(entry.categories).toContain('body');
    }
  });

  it('finds nothing for blanks and nonsense', () => {
    expect(refs('  ').all).toEqual([]);
    expect(refs('xyzq').all).toEqual([]);
  });
});
