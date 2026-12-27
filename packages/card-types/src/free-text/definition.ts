import { firstLine } from '../shared.js';
import type { CardTypeDefinition, FieldIssue, GradeResult } from '../types.js';
import { freeTextFieldsSchema, type FreeTextFields } from './schema.js';

/** Lower case, ae/oe/ue/ss for umlauts and sharp s, so "Größe" and "groesse" compare equal. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss');
}

export interface KeywordMatch {
  found: string[];
  missing: string[];
}

/** Substring match per keyword (a partial word is enough); blank keywords are ignored. */
export function matchKeywords(keywords: readonly string[], text: string): KeywordMatch {
  const haystack = normalizeForMatch(text);
  const found: string[] = [];
  const missing: string[] = [];
  for (const keyword of keywords) {
    const needle = normalizeForMatch(keyword).trim();
    if (needle === '') continue;
    (haystack.includes(needle) ? found : missing).push(keyword);
  }
  return { found, missing };
}

export function hasKeywords(fields: FreeTextFields): boolean {
  return fields.keywords.some((k) => k.trim() !== '');
}

function responseText(response: unknown): string {
  if (response === null || typeof response !== 'object') return '';
  const text = (response as { text?: unknown }).text;
  return typeof text === 'string' ? text : '';
}

export const freeTextType: CardTypeDefinition<FreeTextFields> = {
  id: 'free-text',
  version: 1,
  labelKey: 'cardTypes.freeText.label',
  icon: 'penLine',
  fieldsSchema: freeTextFieldsSchema,
  emptyFields: () => ({ prompt: '', answer: '', keywords: [], extra: '' }),
  generateCards: () => [{ ordinal: 1, key: 'q' }],
  summary: (fields, repeated) => firstLine(fields.prompt, repeated),
  faces: (fields) => {
    const extra = fields.extra.trim();
    return {
      front: fields.prompt,
      back: extra === '' ? fields.answer : `${fields.answer}\n\n${extra}`,
    };
  },
  hidden: (fields) =>
    hasKeywords(fields)
      ? [
          {
            labelKey: 'cardTypes.freeText.keywords',
            text: fields.keywords.filter((k) => k.trim() !== '').join(', '),
          },
        ]
      : [],
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    if (fields.prompt.trim() === '') {
      issues.push({ path: 'prompt', messageKey: 'cardTypes.freeText.validation.promptEmpty' });
    }
    if (fields.answer.trim() === '') {
      issues.push({ path: 'answer', messageKey: 'cardTypes.freeText.validation.answerEmpty' });
    }
    return issues;
  },
  // Only a recommendation (ADR 0019 section 4): all keywords found = pass, else fail.
  // Without keywords there is nothing to check; callers must not offer a recommendation then
  // (`hasKeywords`). The result is `fail` with `detail.noKeywords` so it is never mistaken for a verdict.
  grade: (fields, _card, response): GradeResult => {
    if (!hasKeywords(fields)) {
      return {
        correct: false,
        suggested: 'fail',
        detail: { found: [], missing: [], noKeywords: true },
      };
    }
    const { found, missing } = matchKeywords(fields.keywords, responseText(response));
    const correct = missing.length === 0;
    return {
      correct,
      suggested: correct ? 'pass' : 'fail',
      detail: { found, missing, noKeywords: false },
    };
  },
};
