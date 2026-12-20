// Timing test (ADR 0019 section 2): 5,000 entries, 1,000 characters, under 2 ms per call.
import { describe, expect, it } from 'vitest';
import { buildMatcher, findMatches, type MatchEntry } from './matcher.js';

describe('findMatches performance', () => {
  it('stays under 2 ms per call with 5,000 entries and 1,000 characters', () => {
    const entries: MatchEntry[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `e${i}`,
      glossaryId: i % 2 ? 'g1' : 'g2',
      term: `Begriff${i}`,
      synonyms: [`Synonym${i}`, `Herz Kreislauf ${i}`],
      latin: `Terminus ${i}`,
      createdAt: '2026-01-01T00:00:00.000Z',
    }));
    const matcher = buildMatcher(entries, ['g1', 'g2']);
    const words = [
      'Begriff12',
      'der',
      'Synonym40',
      'Herz',
      'Kreislauf',
      'Begriff4999',
      'Terminus',
      '7',
    ];
    let text = '';
    for (let i = 0; text.length < 1000; i++) text += `${words[i % words.length]} `;
    text = text.slice(0, 1000);
    for (let i = 0; i < 50; i++) findMatches(text, matcher, 'all', new Set());
    const runs = 500;
    const t = Date.now();
    for (let i = 0; i < runs; i++) findMatches(text, matcher, 'all', new Set());
    const per = (Date.now() - t) / runs;
    expect(findMatches(text, matcher, 'all', new Set()).length).toBeGreaterThan(10);
    expect(per).toBeLessThan(2);
  });
});
