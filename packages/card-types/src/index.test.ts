import { describe, expect, it } from 'vitest';
import { basicType, createRegistry, packageName } from './index.js';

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
});
