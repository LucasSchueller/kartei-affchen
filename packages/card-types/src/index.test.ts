import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  basicType,
  builtinCardTypes,
  canEdit,
  cardRefFor,
  collectMediaIds,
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
      icon: 'fileText',
      fieldsSchema: z.looseObject({ text: z.string() }),
      emptyFields: () => ({ text: '' }),
      generateCards: () => [{ ordinal: 1, key: 'a' }],
      summary: (f) => f.text,
      faces: (f) => ({ front: f.text, back: '' }),
      validate: () => [],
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
      icon: 'fileText',
      fieldsSchema: z.null(),
      emptyFields: () => null,
      generateCards: () => [
        { ordinal: 1, key: 'a' },
        { ordinal: 2, key: 'a' },
      ],
      summary: () => '',
      faces: () => ({ front: '', back: '' }),
      validate: () => [],
    };
    expect(() => generateCardsChecked(dup, null)).toThrow(/Duplicate/);
    expect(generateCardsChecked(basicType, basicType.emptyFields())).toHaveLength(1);
  });
});

describe('basic.faces (golden, mirrors the former cardFaces logic)', () => {
  const fields = { front: 'Q', back: 'A', reverse: true };

  it('forward card shows front then back', () => {
    expect(basicType.faces(fields, { key: 'fwd', ordinal: 1 })).toEqual({ front: 'Q', back: 'A' });
  });

  it('reverse card swaps the sides', () => {
    expect(basicType.faces(fields, { key: 'rev', ordinal: 2 })).toEqual({ front: 'A', back: 'Q' });
  });

  it('missing or non-string fields become empty strings', () => {
    const broken = { reverse: false } as unknown as Parameters<typeof basicType.faces>[0];
    expect(basicType.faces(broken, { key: 'fwd', ordinal: 1 })).toEqual({ front: '', back: '' });
    expect(basicType.faces(broken, { key: 'rev', ordinal: 2 })).toEqual({ front: '', back: '' });
  });

  it('unknown key behaves like forward', () => {
    expect(basicType.faces(fields, { key: 'zzz', ordinal: 9 })).toEqual({ front: 'Q', back: 'A' });
  });
});

describe('basic.validate', () => {
  it('flags an empty front', () => {
    expect(basicType.validate({ front: '  ', back: 'x', reverse: false })).toEqual([
      { path: 'front', messageKey: 'note.validation.frontEmpty' },
    ]);
    expect(basicType.validate({ front: 'a', back: '', reverse: false })).toEqual([]);
  });
});

describe('plugin helpers', () => {
  const idA = '0192f5c0-0000-7000-8000-000000000001';
  const idB = '0192f5c0-0000-7000-8000-000000000002';
  const def = basicType as CardTypeDefinition<unknown>;

  it('canEdit compares type versions', () => {
    expect(canEdit(def, { typeVersion: 0 })).toBe(true);
    expect(canEdit(def, { typeVersion: 1 })).toBe(true);
    expect(canEdit(def, { typeVersion: 2 })).toBe(false);
  });

  it('collectMediaIds scans nested strings, unique, in order', () => {
    const fields = {
      front: `![](media:${idB}) and ![](media:${idA})`,
      back: { deep: [`x media:${idB}`, 5, null] },
    };
    expect(collectMediaIds(def, fields)).toEqual([idB, idA]);
    expect(collectMediaIds(def, { front: 'none' })).toEqual([]);
  });

  it('collectMediaIds prefers def.mediaIds and de-duplicates', () => {
    const custom = { ...basicType, mediaIds: () => [idA, idA, idB] } as CardTypeDefinition<unknown>;
    expect(collectMediaIds(custom, {})).toEqual([idA, idB]);
  });

  it('cardRefFor resolves the key by ordinal, undefined when gone', () => {
    const fields = { front: 'a', back: 'b', reverse: false };
    expect(cardRefFor(def, fields, 1)).toEqual({ key: 'fwd', ordinal: 1 });
    expect(cardRefFor(def, fields, 2)).toBeUndefined();
    expect(cardRefFor(def, { ...fields, reverse: true }, 2)).toEqual({ key: 'rev', ordinal: 2 });
    expect(cardRefFor(def, fields, 99)).toBeUndefined();
  });

  it('builtin types register without error and convert to JSON Schema', () => {
    const types = builtinCardTypes();
    expect(() => createRegistry(types)).not.toThrow();
    for (const d of types) {
      expect(() => z.toJSONSchema(d.fieldsSchema)).not.toThrow();
      expect(d.icon).not.toBe('');
    }
  });
});

it('gives every card type its own icon', () => {
  const icons = builtinCardTypes().map((d) => d.icon);
  expect(new Set(icons).size).toBe(icons.length);
});
