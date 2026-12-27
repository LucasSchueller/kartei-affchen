import { describe, expect, it } from 'vitest';
import { builtinCardTypes, createRegistry, mnemonicType, type MnemonicFields } from '../index.js';

const REF = { key: 'all', ordinal: 1 };
const make = (over: Partial<MnemonicFields> = {}): MnemonicFields => ({
  word: 'NIE',
  prompt: 'Himmelsrichtungen',
  letters: [
    { id: 'n', letter: 'N', meaning: 'Norden' },
    { id: 'i', letter: 'I', meaning: 'irgendwo' },
  ],
  ...over,
});

describe('mnemonic type', () => {
  it('has one card all and one sub-item per letter', () => {
    expect(createRegistry(builtinCardTypes()).get('mnemonic')).toBe(mnemonicType);
    expect(mnemonicType.generateCards(make())).toEqual([REF]);
    expect(mnemonicType.subItems!(make(), REF)).toEqual([
      { id: 'n', label: 'N' },
      { id: 'i', label: 'I' },
    ]);
    expect(mnemonicType.summary(make())).toBe('NIE');
  });

  it('takes a default for the letters', () => {
    expect(mnemonicType.fieldsSchema.parse({ word: 'w', prompt: '' })).toMatchObject({
      letters: [],
    });
  });

  it('faces show the letters in front and their meanings behind', () => {
    expect(mnemonicType.faces(make(), REF)).toEqual({
      front: '**NIE**\n\nHimmelsrichtungen\n\n- N\n- I',
      back: '- **N:** Norden\n- **I:** irgendwo',
    });
    expect(mnemonicType.faces(make({ prompt: ' ', letters: [] }), REF).front).toBe('**NIE**\n');
  });

  it('validates word, letters and meanings; the prompt is optional', () => {
    expect(mnemonicType.validate(make({ prompt: '' }))).toEqual([]);
    expect(mnemonicType.validate(make({ word: '', letters: [] })).map((i) => i.path)).toEqual([
      'word',
      'letters',
    ]);
    const letters = [{ id: 'n', letter: ' ', meaning: '' }];
    expect(mnemonicType.validate(make({ letters })).map((i) => i.path)).toEqual([
      'letters.0.letter',
      'letters.0.meaning',
    ]);
  });
});
