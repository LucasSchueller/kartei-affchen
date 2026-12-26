import { describe, expect, it } from 'vitest';
import {
  builtinCardTypes,
  createRegistry,
  orderSteps,
  sequenceType,
  type SequenceFields,
} from '../index.js';

const REF = { key: 'q', ordinal: 1 };
const make = (texts = ['Eins', 'Zwei', 'Drei'], over: Partial<SequenceFields> = {}) => ({
  prompt: 'Sortiere',
  steps: texts.map((text, i) => ({ id: `s${i}`, text })),
  arrows: true,
  ...over,
});
const grade = (f: SequenceFields, order: unknown) => sequenceType.grade!(f, REF, { order });

describe('sequence type', () => {
  it('is registered with one card q and defaults for non-text fields', () => {
    expect(createRegistry(builtinCardTypes()).get('sequence')).toBe(sequenceType);
    expect(sequenceType.generateCards(make())).toEqual([{ ordinal: 1, key: 'q' }]);
    expect(sequenceType.fieldsSchema.parse({ prompt: 'p' })).toMatchObject({
      steps: [],
      arrows: true,
    });
  });

  it('never offers the right order, whatever the random numbers are', () => {
    for (const texts of [
      ['a', 'b'],
      ['a', 'b', 'c'],
      ['a', 'a', 'b'],
      ['b', 'a', 'a', 'a'],
    ]) {
      for (let seed = 0; seed < 50; seed++) {
        let x = seed;
        const rng = () => ((x = (x * 7 + 3) % 11), x / 11);
        const offered = orderSteps(make(texts), rng).map((s) => s.text);
        expect(offered).not.toEqual(texts);
        expect([...offered].sort()).toEqual([...texts].sort());
      }
    }
    // Zero-based worst case: an rng that keeps every item in place.
    expect(orderSteps(make(['a', 'b']), () => 0.999).map((s) => s.text)).toEqual(['b', 'a']);
  });

  it('keeps identical steps as they are (nothing to sort)', () => {
    expect(orderSteps(make(['a', 'a']), () => 0).map((s) => s.text)).toEqual(['a', 'a']);
  });

  it('recommends pass only for a fully right order; equal texts are interchangeable', () => {
    expect(grade(make(), ['s0', 's1', 's2']).suggested).toBe('pass');
    expect(grade(make(), ['s1', 's0', 's2'])).toMatchObject({
      suggested: 'fail',
      detail: { wrong: [0, 1] },
    });
    expect(grade(make(['a', 'b', 'a']), ['s2', 's1', 's0']).suggested).toBe('pass');
    for (const bad of [undefined, ['s0'], ['s0', 's0', 's1'], ['s0', 's1', 'x']]) {
      expect(grade(make(), bad)).toMatchObject({ suggested: 'fail', detail: { invalid: true } });
    }
  });

  it('faces hide the order on the front and number it on the back', () => {
    const faces = sequenceType.faces(make(['b', 'a', 'c']), REF);
    expect(faces.front).toBe('Sortiere\n\n- a\n- b\n- c');
    expect(faces.back).toBe('1. b\n2. a\n3. c');
    expect(sequenceType.faces(make(['a', 'b']), REF).front).toBe('Sortiere\n\n- b\n- a');
  });

  it('validates prompt, step count, empty and identical steps', () => {
    const paths = (f: SequenceFields) => sequenceType.validate(f).map((i) => i.messageKey);
    expect(paths(make())).toEqual([]);
    expect(paths(make(['a'], { prompt: ' ' }))).toEqual([
      'cardTypes.sequence.validation.promptEmpty',
      'cardTypes.sequence.validation.tooFewSteps',
    ]);
    expect(paths(make(['a', 'a']))).toEqual(['cardTypes.sequence.validation.allSame']);
    expect(sequenceType.validate(make(['a', ' '])).map((i) => i.path)).toEqual(['steps.1.text']);
  });
});
