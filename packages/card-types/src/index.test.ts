import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  basicType,
  createRegistry,
  generateCardsChecked,
  packageName,
  parseFields,
  type CardTypeDefinition,
} from './index.js';

describe('@kartei/card-types', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/card-types');
  });

  it('basic without reverse yields one card', () => {
    expect(basicType.generateCards({ front: 'a', back: 'b', reverse: false })).toEqual([
      { ordinal: 1, key: 'fwd' },
    ]);
  });

  it('basic with reverse yields two cards', () => {
    expect(basicType.generateCards({ front: 'a', back: 'b', reverse: true })).toEqual([
      { ordinal: 1, key: 'fwd' },
      { ordinal: 2, key: 'rev' },
    ]);
  });

  it('schema rejects missing fields and accepts empty fields', () => {
    expect(basicType.fieldsSchema.safeParse({ front: 'a', back: 'b' }).success).toBe(false);
    expect(basicType.fieldsSchema.safeParse({ front: 'a', reverse: true }).success).toBe(false);
    expect(basicType.fieldsSchema.safeParse(basicType.emptyFields()).success).toBe(true);
  });

  it('summary uses the first line of the front', () => {
    expect(basicType.summary({ front: '\nTitle\nmore', back: '', reverse: false })).toBe('Title');
  });

  it('registry returns known types, undefined for unknown ones', () => {
    const reg = createRegistry([basicType]);
    expect(reg.get('basic')).toBe(basicType);
    expect(reg.get('cloze')).toBeUndefined();
    expect(reg.list()).toHaveLength(1);
  });

  it('registry throws on duplicate registration', () => {
    expect(() => createRegistry([basicType, basicType])).toThrow();
  });

  it('basic schema keeps unknown fields', () => {
    const parsed = basicType.fieldsSchema.parse({
      front: 'a',
      back: 'b',
      reverse: false,
      extra: 1,
    });
    expect(parsed).toMatchObject({ extra: 1 });
  });

  it('basic card keys are stable', () => {
    // "fwd" and "rev" identify stored cards and must never change.
    const keys = basicType.generateCards({ front: '', back: '', reverse: true }).map((c) => c.key);
    expect(keys).toEqual(['fwd', 'rev']);
  });

  it('parseFields migrates older versions, then validates', () => {
    const v2: CardTypeDefinition<{ text: string }> = {
      id: 'fake',
      version: 2,
      labelKey: 'x',
      fieldsSchema: z.looseObject({ text: z.string() }),
      emptyFields: () => ({ text: '' }),
      generateCards: () => [{ ordinal: 1, key: 'a' }],
      summary: (f) => f.text,
      migrate: (old) => ({ text: (old as { title: string }).title }),
    };
    expect(parseFields(v2, { title: 'hi' }, 1)).toEqual({ text: 'hi' });
    expect(parseFields(v2, { text: 'ok' }, 2)).toEqual({ text: 'ok' });
    expect(() => parseFields(v2, { title: 'hi' }, 2)).toThrow();
  });

  it('generateCardsChecked throws on duplicate keys', () => {
    const dup: CardTypeDefinition<null> = {
      id: 'dup',
      version: 1,
      labelKey: 'x',
      fieldsSchema: z.null(),
      emptyFields: () => null,
      generateCards: () => [
        { ordinal: 1, key: 'a' },
        { ordinal: 2, key: 'a' },
      ],
      summary: () => '',
    };
    expect(() => generateCardsChecked(dup, null)).toThrow(/Duplicate/);
    expect(generateCardsChecked(basicType, basicType.emptyFields())).toHaveLength(1);
  });
});
