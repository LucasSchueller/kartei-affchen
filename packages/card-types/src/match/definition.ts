import { firstLine, listItem, shuffleUnsorted } from '../shared.js';
import type { CardTypeDefinition, FieldIssue, GradeResult } from '../types.js';
import { matchFieldsSchema, type MatchFields, type MatchPair } from './schema.js';

const rightOf = (pair: MatchPair): string => pair.right.trim();

/** Right side in display order; never aligned with the left side if right texts differ. */
export function orderRights(fields: MatchFields, rng: () => number): MatchPair[] {
  return shuffleUnsorted(fields.pairs, rightOf, rng);
}

/** Assignment: id of the left pair to the id of the pair whose right side was chosen. */
export type MatchAssignment = Readonly<Record<string, string>>;

/**
 * Left ids that are unassigned or wrong; equal right texts are interchangeable.
 * `undefined` for unknown ids or a right side used twice.
 */
export function wrongPairs(fields: MatchFields, assigned: MatchAssignment): string[] | undefined {
  const byId = new Map(fields.pairs.map((p) => [p.id, rightOf(p)]));
  const entries = Object.entries(assigned);
  if (entries.some(([l, r]) => !byId.has(l) || !byId.has(r))) return undefined;
  if (new Set(entries.map(([, r]) => r)).size !== entries.length) return undefined;
  return fields.pairs
    .filter((p) => {
      const chosen = Object.hasOwn(assigned, p.id) ? assigned[p.id] : undefined;
      return chosen === undefined || byId.get(chosen) !== rightOf(p);
    })
    .map((p) => p.id);
}

function answeredPairs(response: unknown): MatchAssignment | undefined {
  if (response === null || typeof response !== 'object') return undefined;
  const pairs = (response as { pairs?: unknown }).pairs;
  if (pairs === null || typeof pairs !== 'object' || Array.isArray(pairs)) return undefined;
  if (!Object.values(pairs).every((v) => typeof v === 'string')) return undefined;
  return pairs as MatchAssignment;
}

export const matchType: CardTypeDefinition<MatchFields> = {
  id: 'match',
  version: 1,
  labelKey: 'cardTypes.match.label',
  icon: 'arrowLeftRight',
  fieldsSchema: matchFieldsSchema,
  emptyFields: () => ({
    prompt: '',
    pairs: [
      { id: 'a', left: '', right: '' },
      { id: 'b', left: '', right: '' },
    ],
  }),
  generateCards: () => [{ ordinal: 1, key: 'q' }],
  summary: (fields, repeated) => firstLine(fields.prompt, repeated),
  faces: (fields) => {
    // Sorted right side: the front must not give the assignment away.
    const rights = fields.pairs.map(rightOf).sort((a, b) => a.localeCompare(b, 'de'));
    return {
      front: [
        fields.prompt,
        '',
        ...fields.pairs.map((p) => listItem(p.left)),
        '',
        rights.join(' · '),
      ].join('\n'),
      back: fields.pairs.map((p) => listItem(`${p.left} → ${p.right}`)).join('\n'),
    };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    const key = 'cardTypes.match.validation';
    if (fields.prompt.trim() === '') {
      issues.push({ path: 'prompt', messageKey: `${key}.promptEmpty` });
    }
    if (fields.pairs.length < 2) {
      issues.push({ path: 'pairs', messageKey: `${key}.tooFewPairs` });
    }
    fields.pairs.forEach((p, i) => {
      if (p.left.trim() === '') {
        issues.push({ path: `pairs.${i}.left`, messageKey: `${key}.leftEmpty` });
      }
      if (rightOf(p) === '') {
        issues.push({ path: `pairs.${i}.right`, messageKey: `${key}.rightEmpty` });
      }
    });
    return issues;
  },
  // All-or-nothing, like the other checked types. A recommendation, never a rating.
  grade: (fields, _card, response): GradeResult => {
    const assigned = answeredPairs(response);
    const wrong = assigned ? wrongPairs(fields, assigned) : undefined;
    const correct = wrong !== undefined && wrong.length === 0 && fields.pairs.length > 0;
    return {
      correct,
      suggested: correct ? 'pass' : 'fail',
      detail: { wrong: wrong ?? [], invalid: wrong === undefined },
    };
  },
};
