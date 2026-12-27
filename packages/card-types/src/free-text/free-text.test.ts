import { describe, expect, it } from 'vitest';
import { builtinCardTypes, createRegistry, freeTextType, matchKeywords } from '../index.js';
import type { FreeTextFields } from './schema.js';

// ADR 0019 section 4 (Freitext).
const REF = { key: 'q', ordinal: 1 };
const make = (over: Partial<FreeTextFields> = {}): FreeTextFields => ({
  prompt: 'Name the layers\nsecond line',
  answer: 'Skin, Größe, Fett',
  keywords: ['größe', 'Haut'],
  extra: '',
  ...over,
});
const grade = (f: FreeTextFields, text: unknown) => freeTextType.grade!(f, REF, { text });

describe('free-text type', () => {
  it('parses with defaults for optional fields', () => {
    const parsed = freeTextType.fieldsSchema.parse({ prompt: 'p', answer: 'a' });
    expect(parsed).toMatchObject({ keywords: [], extra: '' });
  });

  it('generates exactly one card and is registered', () => {
    expect(freeTextType.generateCards(make())).toEqual([{ ordinal: 1, key: 'q' }]);
    expect(createRegistry(builtinCardTypes()).get('free-text')).toBe(freeTextType);
    expect(freeTextType.summary(make())).toBe('Name the layers');
  });

  it('faces show the prompt in front and answer plus extra behind', () => {
    expect(freeTextType.faces(make({ extra: 'Note' }), REF)).toEqual({
      front: make().prompt,
      back: 'Skin, Größe, Fett\n\nNote',
    });
  });

  it('names the keywords the faces leave out', () => {
    expect(freeTextType.hidden?.(make({ keywords: ['a', ' ', 'b'] }))).toEqual([
      { labelKey: 'cardTypes.freeText.keywords', text: 'a, b' },
    ]);
    expect(freeTextType.hidden?.(make({ keywords: [' '] }))).toEqual([]);
  });

  it('validate requires prompt and answer', () => {
    expect(freeTextType.validate(make())).toEqual([]);
    expect(freeTextType.validate(make({ prompt: ' ', answer: '' })).map((i) => i.path)).toEqual([
      'prompt',
      'answer',
    ]);
  });

  describe('keyword matching', () => {
    it.each([
      ['case-insensitive', 'GROESSE und haut', true],
      ['umlaut as ae/oe/ue', 'Die Groesse, die HAUT', true],
      ['umlaut typed, keyword ASCII', 'Größe Haut', true],
      ['partial word is enough', 'Hautschicht, Größenordnung', true],
      ['missing keyword', 'nur Größe', false],
      ['empty answer', '', false],
    ])('%s', (_name, text, pass) => {
      const result = grade(make(), text);
      expect(result.correct).toBe(pass);
      expect(result.suggested).toBe(pass ? 'pass' : 'fail');
    });

    it('treats ß as ss in both directions', () => {
      expect(matchKeywords(['Strasse'], 'die Straße').missing).toEqual([]);
      expect(matchKeywords(['Straße'], 'strasse').missing).toEqual([]);
    });

    it('lists found and missing keywords', () => {
      expect(grade(make(), 'Größe').detail).toMatchObject({ found: ['größe'], missing: ['Haut'] });
    });

    it('without keywords there is no recommendation basis', () => {
      expect(grade(make({ keywords: [] }), 'anything').detail).toMatchObject({ noKeywords: true });
      expect(grade(make({ keywords: [' '] }), 'x').detail).toMatchObject({ noKeywords: true });
    });

    it('ignores a malformed response', () => {
      expect(freeTextType.grade!(make(), REF, null).suggested).toBe('fail');
    });
  });
});
