import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { builtinCardTypes, cardRefFor, clozeType, createRegistry } from '../index.js';
import type { ClozeFields } from './schema.js';

const f = (text: string, mode: ClozeFields['mode'] = 'perCloze'): ClozeFields => ({ text, mode });
const keys = (x: ClozeFields) => clozeType.generateCards(x).map((s) => s.key);

describe('cloze hidden', () => {
  it('names the hints the preview leaves out', () => {
    expect(clozeType.hidden?.(f('{{c1::Lee::Seite}} und {{c2::Luv}} {{c3::x::Kurs}}'))).toEqual([
      { labelKey: 'cardTypes.cloze.hints', text: 'Seite, Kurs' },
    ]);
    expect(clozeType.hidden?.(f('{{c1::Lee}}'))).toEqual([]);
  });
});

describe('cloze generateCards', () => {
  it('creates c1 and c3 for text with c1, c3, c1', () => {
    const specs = clozeType.generateCards(f('{{c1::a}} {{c3::b}} {{c1::c}}'));
    expect(specs).toEqual([
      { ordinal: 1, key: 'c1' },
      { ordinal: 3, key: 'c3' },
    ]);
  });

  it('single mode yields exactly one card "all"', () => {
    expect(clozeType.generateCards(f('{{c1::a}} {{c2::b}}', 'single'))).toEqual([
      { ordinal: 1, key: 'all' },
    ]);
  });

  it('mode switch back and forth gives the same keys', () => {
    const text = '{{c1::a}} {{c2::b}}';
    const before = keys(f(text));
    expect(keys(f(text, 'single'))).toEqual(['all']);
    expect(keys(f(text))).toEqual(before);
  });

  it('removing c2 removes only c2', () => {
    expect(keys(f('{{c1::a}} {{c2::b}} {{c3::c}}'))).toEqual(['c1', 'c2', 'c3']);
    expect(keys(f('{{c1::a}} b {{c3::c}}'))).toEqual(['c1', 'c3']);
  });

  it('keys ignore text outside clozes, answers and hints (property)', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const word = () => Math.floor(rnd() * 1e6).toString(36);
    const nums = [1, 2, 5, 2, 7];
    const build = () =>
      nums
        .map((n) => `${word()} {{c${n}::${word()}${rnd() < 0.5 ? `::${word()}` : ''}}}`)
        .join(' ') + ` ${word()}`;
    for (let i = 0; i < 50; i++) expect(keys(f(build()))).toEqual(['c1', 'c2', 'c5', 'c7']);
  });

  it('text without clozes yields no cards in perCloze mode', () => {
    expect(keys(f('plain'))).toEqual([]);
  });

  it('cardRefFor finds a card and returns undefined for a removed cloze', () => {
    const fields = f('{{c1::a}} {{c3::b}}');
    const def = clozeType as never;
    expect(cardRefFor(def, fields, 3)).toEqual({ key: 'c3', ordinal: 3 });
    expect(cardRefFor(def, fields, 2)).toBeUndefined();
  });
});

describe('cloze faces', () => {
  const fields = f('A {{c1::x}} B {{c2::y}}');
  it('activates only the cloze of the card', () => {
    expect(clozeType.faces(fields, { key: 'c2', ordinal: 2 })).toEqual({
      front: fields.text,
      back: fields.text,
      cloze: { active: [2] },
    });
  });
  it('hides all clozes for an orphaned key such as a removed c2', () => {
    const orphan = f('{{c1::x}} {{c3::y}}');
    expect(clozeType.faces(orphan, { key: 'c2', ordinal: 2 }).cloze).toEqual({ active: 'all' });
    expect(clozeType.faces(orphan, { key: 'bogus', ordinal: 9 }).cloze).toEqual({ active: 'all' });
  });
  it('ignores cloze numbers outside 1..999 in generateCards', () => {
    expect(keys(f('{{c0::x}} {{c1000::y}} {{c1::z}}'))).toEqual(['c1']);
    expect(keys(f('{{c0::x}} {{c1000::y}}'))).toEqual([]);
  });
  it('activates all clozes for the single card', () => {
    expect(clozeType.faces(f(fields.text, 'single'), { key: 'all', ordinal: 1 }).cloze).toEqual({
      active: 'all',
    });
  });
});

describe('cloze summary, validate, schema', () => {
  it('summary shows answers without markup and is shortened', () => {
    expect(clozeType.summary(f('ASS {{c1::250 mg::Dosis}} i.v.'))).toBe('ASS 250 mg i.v.');
    expect(clozeType.summary(f(`{{c1::${'x'.repeat(300)}}}`)).length).toBeLessThanOrEqual(120);
  });
  it('validate requires at least one cloze', () => {
    expect(clozeType.validate(f('no cloze'))).toEqual([
      { path: 'text', messageKey: 'cardTypes.cloze.validation.noCloze' },
    ]);
    expect(clozeType.validate(f('{{c1::ok}}'))).toEqual([]);
  });
  it('mode defaults to perCloze and unknown fields survive', () => {
    const parsed = clozeType.fieldsSchema.parse({ text: 'a', extra: 1 }) as Record<string, unknown>;
    expect(parsed.mode).toBe('perCloze');
    expect(parsed.extra).toBe(1);
  });
  it('is registered and converts to JSON Schema', () => {
    expect(builtinCardTypes().some((d) => d.id === 'cloze')).toBe(true);
    expect(() => createRegistry(builtinCardTypes())).not.toThrow();
    expect(() => z.toJSONSchema(clozeType.fieldsSchema)).not.toThrow();
  });
});
