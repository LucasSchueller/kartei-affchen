import { describe, expect, it } from 'vitest';
import { BUILTIN_LINK_KINDS, DEFAULT_DAY_KINDS } from './planning-defaults.js';

describe('planning defaults (ADR 0019 sections 1 and 3)', () => {
  it('default day kinds have the documented keys and budgets (section 1)', () => {
    expect(DEFAULT_DAY_KINDS.map((k) => [k.key, k.minutes])).toEqual([
      ['normal', null],
      ['short', 15],
      ['free', null],
      ['none', 0],
    ]);
  });

  it('labels are i18n keys, not text (section 1)', () => {
    for (const k of DEFAULT_DAY_KINDS) expect(k.labelKey).toMatch(/^dayKind\.[a-z]+$/);
    for (const k of BUILTIN_LINK_KINDS) {
      expect(k.labelKey).toMatch(/^linkKind\.[A-Za-z]+$/);
      expect(k.inverseLabelKey).toBe(`${k.labelKey}.inverse`);
    }
  });

  it('built-in link kinds are the six of the ADR and their inverses map back (section 3)', () => {
    const byKey = new Map(BUILTIN_LINK_KINDS.map((k) => [k.key, k]));
    expect([...byKey.keys()]).toEqual([
      'relevantFor',
      'seeAlso',
      'causeOf',
      'consequenceOf',
      'oppositeOf',
      'confusableWith',
    ]);
    for (const k of BUILTIN_LINK_KINDS) expect(byKey.get(k.inverseKey)?.inverseKey).toBe(k.key);
    expect(byKey.get('causeOf')?.inverseKey).toBe('consequenceOf');
  });
});
