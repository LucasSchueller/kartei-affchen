import { describe, expect, it } from 'vitest';
import { builtinCardTypes, createRegistry, explainType } from '../index.js';

// ADR 0019 section 4 (Erklärkarte).
const REF = { key: 'q', ordinal: 1 };

describe('explain type', () => {
  it('parses with default extra and has no grade', () => {
    expect(explainType.fieldsSchema.parse({ prompt: 'p', answer: 'a' })).toMatchObject({
      extra: '',
    });
    expect(Object.hasOwn(explainType, 'grade')).toBe(false);
  });

  it('generates one card and is registered', () => {
    expect(explainType.generateCards(explainType.emptyFields())).toEqual([
      { ordinal: 1, key: 'q' },
    ]);
    expect(createRegistry(builtinCardTypes()).get('explain')).toBe(explainType);
  });

  it('faces and summary', () => {
    const f = { prompt: 'Explain X\nmore', answer: 'Because', extra: 'Hint' };
    expect(explainType.faces(f, REF)).toEqual({ front: f.prompt, back: 'Because\n\nHint' });
    expect(explainType.summary(f)).toBe('Explain X');
  });

  it('validate requires prompt and answer', () => {
    expect(explainType.validate({ prompt: '', answer: ' ', extra: '' }).map((i) => i.path)).toEqual(
      ['prompt', 'answer'],
    );
    expect(explainType.validate({ prompt: 'p', answer: 'a', extra: '' })).toEqual([]);
  });
});
