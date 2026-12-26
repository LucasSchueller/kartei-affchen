import { describe, expect, it } from 'vitest';
import { parseQuery } from '@kartei/search';
import { reviewQuery, versionChanged } from './review';

describe('source version', () => {
  it('asks only for a new, non-empty version', () => {
    expect(versionChanged('2025', '2027')).toBe(true);
    expect(versionChanged(undefined, '2025')).toBe(true);
    expect(versionChanged('2025', ' 2025 ')).toBe(false);
    expect(versionChanged('2025', undefined)).toBe(false);
  });

  it('builds a browser query the search understands, quoting spaces', () => {
    expect(reviewQuery('NS')).toBe('quelle:NS ist:prüfen');
    expect(reviewQuery('AP 3')).toBe('quelle:"AP 3" ist:prüfen');
    expect(parseQuery(reviewQuery('AP 3')).problems).toEqual([]);
  });
});
