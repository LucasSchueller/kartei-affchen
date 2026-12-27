import { firstLine, listItem, shuffleUnsorted } from '../shared.js';
import type { CardTypeDefinition, FieldIssue, GradeResult } from '../types.js';
import { sequenceFieldsSchema, type SequenceFields, type SequenceStep } from './schema.js';

const textOf = (step: SequenceStep): string => step.text.trim();

/** Steps in the order they are offered for sorting; never already right if texts differ. */
export function orderSteps(fields: SequenceFields, rng: () => number): SequenceStep[] {
  return shuffleUnsorted(fields.steps, textOf, rng);
}

/**
 * Positions (0-based) of an answered order that are wrong; equal texts are interchangeable.
 * `undefined` when `order` is not a permutation of the step ids.
 */
export function wrongPositions(
  fields: SequenceFields,
  order: readonly string[],
): number[] | undefined {
  const byId = new Map(fields.steps.map((s) => [s.id, textOf(s)]));
  if (order.length !== fields.steps.length || new Set(order).size !== order.length)
    return undefined;
  if (order.some((id) => !byId.has(id))) return undefined;
  return order.flatMap((id, i) =>
    byId.get(id) === textOf(fields.steps[i] as SequenceStep) ? [] : [i],
  );
}

function answeredOrder(response: unknown): string[] | undefined {
  if (response === null || typeof response !== 'object') return undefined;
  const order = (response as { order?: unknown }).order;
  if (!Array.isArray(order) || !order.every((s) => typeof s === 'string')) return undefined;
  return order;
}

export const sequenceType: CardTypeDefinition<SequenceFields> = {
  id: 'sequence',
  version: 1,
  labelKey: 'cardTypes.sequence.label',
  icon: 'listOrdered',
  fieldsSchema: sequenceFieldsSchema,
  emptyFields: () => ({
    prompt: '',
    steps: [
      { id: 'a', text: '' },
      { id: 'b', text: '' },
    ],
    arrows: true,
  }),
  generateCards: () => [{ ordinal: 1, key: 'q' }],
  summary: (fields, repeated) => firstLine(fields.prompt, repeated),
  faces: (fields) => {
    const texts = fields.steps.map(textOf);
    // The front must not give the order away: alphabetical, reversed if that is the answer.
    let offered = [...texts].sort((a, b) => a.localeCompare(b, 'de'));
    if (offered.every((t, i) => t === texts[i])) offered = offered.reverse();
    return {
      front: [fields.prompt, '', ...offered.map((t) => listItem(t))].join('\n'),
      back: texts.map((t, i) => listItem(t, `${i + 1}.`)).join('\n'),
    };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    const key = 'cardTypes.sequence.validation';
    if (fields.prompt.trim() === '') {
      issues.push({ path: 'prompt', messageKey: `${key}.promptEmpty` });
    }
    if (fields.steps.length < 2) {
      issues.push({ path: 'steps', messageKey: `${key}.tooFewSteps` });
    } else if (new Set(fields.steps.map(textOf)).size === 1 && textOf(fields.steps[0]!) !== '') {
      issues.push({ path: 'steps', messageKey: `${key}.allSame` });
    }
    fields.steps.forEach((s, i) => {
      if (textOf(s) === '') {
        issues.push({ path: `steps.${i}.text`, messageKey: `${key}.stepEmpty` });
      }
    });
    return issues;
  },
  // Right only when every position is right. A recommendation, never a rating.
  grade: (fields, _card, response): GradeResult => {
    const order = answeredOrder(response);
    const wrong = order ? wrongPositions(fields, order) : undefined;
    const correct = wrong !== undefined && wrong.length === 0 && fields.steps.length > 0;
    return {
      correct,
      suggested: correct ? 'pass' : 'fail',
      detail: { order: order ?? [], wrong: wrong ?? [], invalid: wrong === undefined },
    };
  },
};
