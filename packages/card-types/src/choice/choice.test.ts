import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  builtinCardTypes,
  cardRefFor,
  choiceType,
  createRegistry,
  orderOptions,
} from '../index.js';
import type { ChoiceFields } from './schema.js';

const REF = { key: 'q', ordinal: 1 };

function make(over: Partial<ChoiceFields> = {}): ChoiceFields {
  return {
    question: 'Which are primes?',
    kind: 'multiple',
    negated: false,
    shuffle: true,
    options: [
      { id: 'a', text: '2', correct: true },
      { id: 'b', text: '4', correct: false },
      { id: 'c', text: '3', correct: true },
    ],
    ...over,
  };
}

const single = make({
  kind: 'single',
  options: [
    { id: 'a', text: 'Paris', correct: true, explanation: 'Capital' },
    { id: 'b', text: 'Rome', correct: false },
  ],
});

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('choice.grade', () => {
  const grade = (f: ChoiceFields, response: unknown) => choiceType.grade!(f, REF, response);
  it.each([
    ['single right', single, { selected: ['a'] }, true],
    ['single wrong', single, { selected: ['b'] }, false],
    ['single empty', single, { selected: [] }, false],
    ['single both', single, { selected: ['a', 'b'] }, false],
    ['multiple complete', make(), { selected: ['c', 'a'] }, true],
    ['multiple subset', make(), { selected: ['a'] }, false],
    ['multiple superset', make(), { selected: ['a', 'b', 'c'] }, false],
    ['multiple empty', make(), { selected: [] }, false],
    ['unknown option id', make(), { selected: ['a', 'zzz'] }, false],
    ['duplicate ids', make(), { selected: ['a', 'a', 'c'] }, false],
    ['malformed response', make(), { selected: 'a' }, false],
    ['null response', make(), null, false],
  ])('%s', (_name, fields, response, correct) => {
    const r = grade(fields, response);
    expect(r.correct).toBe(correct);
    expect(r.suggested).toBe(correct ? 'pass' : 'fail');
  });

  it('names the negation the faces leave out', () => {
    expect(choiceType.hidden?.(make({ negated: true }))).toEqual([
      { labelKey: 'cardTypes.choice.negatedNotice' },
    ]);
    expect(choiceType.hidden?.(make())).toEqual([]);
  });

  it('negation does not change grading', () => {
    expect(grade(make({ negated: true }), { selected: ['a', 'c'] }).correct).toBe(true);
    expect(grade(make({ negated: true }), { selected: ['b'] }).correct).toBe(false);
  });
});

describe('orderOptions', () => {
  const many = make({
    options: Array.from({ length: 8 }, (_, i) => ({
      id: `o${i}`,
      text: `t${i}`,
      correct: i === 0,
      ...(i === 7 ? { pinned: true } : {}),
    })),
  });
  it('is deterministic per seed and differs between seeds', () => {
    const ids = (seed: number) => orderOptions(many, seeded(seed)).map((o) => o.id);
    expect(ids(1)).toEqual(ids(1));
    expect(ids(1)).not.toEqual(ids(2));
  });
  it('keeps stored order without shuffle', () => {
    expect(orderOptions({ ...many, shuffle: false }, seeded(1)).map((o) => o.id)).toEqual(
      many.options.map((o) => o.id),
    );
  });
  it('keeps pinned at index and contains every option once (property)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const out = orderOptions(many, seeded(seed));
      expect(out[7]?.id).toBe('o7');
      expect(out.map((o) => o.id).sort()).toEqual(many.options.map((o) => o.id).sort());
    }
  });
  it('does not mutate the fields', () => {
    const before = many.options.map((o) => o.id);
    orderOptions(many, seeded(3));
    expect(many.options.map((o) => o.id)).toEqual(before);
  });
  it('handles rng values near 1', () => {
    expect(orderOptions(many, () => 0.999999999)).toHaveLength(8);
  });
});

describe('choice definition', () => {
  it('has one stable key q', () => {
    expect(choiceType.generateCards(make())).toEqual([{ ordinal: 1, key: 'q' }]);
    expect(cardRefFor(choiceType as never, make(), 2)).toBeUndefined();
  });
  it('faces: question with options, back marks correct and explanations', () => {
    const f = choiceType.faces(single, REF);
    expect(f.front.startsWith('Which are primes?')).toBe(true);
    expect(f.front).toContain('- Paris');
    expect(f.front).not.toContain('[x]');
    expect(f.back).toContain('- [x] Paris');
    expect(f.back).toContain('Capital');
    expect(f.back).toContain('- [ ] Rome');
  });
  it('summary is the first question line', () => {
    expect(choiceType.summary(make({ question: ' Line1\nLine2' }))).toBe('Line1');
  });
  it('validate accepts good fields and reports problems', () => {
    expect(choiceType.validate(make())).toEqual([]);
    const keys = (f: ChoiceFields) => choiceType.validate(f).map((i) => i.messageKey);
    expect(keys(make({ options: [{ id: 'a', text: 'x', correct: true }] }))).toContain(
      'cardTypes.choice.validation.tooFewOptions',
    );
    expect(
      keys(
        make({
          options: [
            { id: 'a', text: 'x', correct: false },
            { id: 'b', text: 'y', correct: false },
          ],
        }),
      ),
    ).toContain('cardTypes.choice.validation.noCorrect');
    expect(keys({ ...make(), kind: 'single' })).toContain(
      'cardTypes.choice.validation.singleNeedsOne',
    );
    expect(
      keys(
        make({
          options: [
            { id: 'a', text: ' ', correct: true },
            { id: 'b', text: 'y', correct: false },
          ],
        }),
      ),
    ).toContain('cardTypes.choice.validation.optionEmpty');
    expect(keys(make({ question: ' ' }))).toContain('cardTypes.choice.validation.questionEmpty');
  });
  it('emptyFields parse with the schema; schema converts to JSON Schema', () => {
    expect(() => choiceType.fieldsSchema.parse(choiceType.emptyFields())).not.toThrow();
    expect(() => z.toJSONSchema(choiceType.fieldsSchema)).not.toThrow();
  });
  it('is registered in builtinCardTypes', () => {
    expect(builtinCardTypes().map((d) => d.id)).toContain('choice');
    expect(() => createRegistry(builtinCardTypes())).not.toThrow();
  });
});
