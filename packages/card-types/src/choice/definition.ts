import { firstLine } from '../shared.js';
import type { CardTypeDefinition, FieldIssue, GradeResult } from '../types.js';
import { choiceFieldsSchema, type ChoiceFields, type ChoiceOption } from './schema.js';

/**
 * Options in display order. Fisher-Yates over the unpinned options; pinned options keep
 * their stored index. `shuffle: false` returns the stored order. `rng` returns [0, 1).
 */
export function orderOptions(fields: ChoiceFields, rng: () => number): ChoiceOption[] {
  const options = [...fields.options];
  if (!fields.shuffle) return options;
  const free: number[] = [];
  options.forEach((o, i) => {
    if (!o.pinned) free.push(i);
  });
  const values = free.map((i) => options[i] as ChoiceOption);
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [values[i], values[j]] = [values[j] as ChoiceOption, values[i] as ChoiceOption];
  }
  free.forEach((idx, k) => {
    options[idx] = values[k] as ChoiceOption;
  });
  return options;
}

function selectedIds(response: unknown): string[] | undefined {
  if (response === null || typeof response !== 'object') return undefined;
  const selected = (response as { selected?: unknown }).selected;
  if (!Array.isArray(selected) || !selected.every((s) => typeof s === 'string')) return undefined;
  return selected;
}

function result(correct: boolean, detail: Record<string, unknown>): GradeResult {
  return { correct, suggested: correct ? 'pass' : 'fail', detail };
}

export const choiceType: CardTypeDefinition<ChoiceFields> = {
  id: 'choice',
  version: 1,
  labelKey: 'cardTypes.choice.label',
  icon: 'listChecks',
  fieldsSchema: choiceFieldsSchema,
  emptyFields: () => ({
    question: '',
    kind: 'single',
    negated: false,
    shuffle: true,
    options: [
      { id: 'a', text: '', correct: true },
      { id: 'b', text: '', correct: false },
    ],
  }),
  generateCards: () => [{ ordinal: 1, key: 'q' }],
  summary: (fields, repeated) => firstLine(fields.question, repeated),
  faces: (fields) => {
    const front = [fields.question, '', ...fields.options.map((o) => `- ${o.text}`)].join('\n');
    const back = fields.options
      .map((o) => {
        const line = `- [${o.correct ? 'x' : ' '}] ${o.text}`;
        const explanation = o.explanation?.trim();
        return explanation ? `${line}\n  ${explanation.replace(/\r?\n/g, '\n  ')}` : line;
      })
      .join('\n');
    return { front, back };
  },
  hidden: (fields) => (fields.negated ? [{ labelKey: 'cardTypes.choice.negatedNotice' }] : []),
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    if (fields.question.trim() === '') {
      issues.push({ path: 'question', messageKey: 'cardTypes.choice.validation.questionEmpty' });
    }
    if (fields.options.length < 2) {
      issues.push({ path: 'options', messageKey: 'cardTypes.choice.validation.tooFewOptions' });
    }
    const correct = fields.options.filter((o) => o.correct).length;
    if (correct < 1) {
      issues.push({ path: 'options', messageKey: 'cardTypes.choice.validation.noCorrect' });
    } else if (fields.kind === 'single' && correct !== 1) {
      issues.push({ path: 'options', messageKey: 'cardTypes.choice.validation.singleNeedsOne' });
    }
    fields.options.forEach((o, i) => {
      if (o.text.trim() === '') {
        issues.push({
          path: `options.${i}.text`,
          messageKey: 'cardTypes.choice.validation.optionEmpty',
        });
      }
    });
    return issues;
  },
  // All-or-nothing: a partly right multiple-choice answer is wrong (suggested `fail`).
  // Negation is display only and never changes grading.
  grade: (fields, _card, response) => {
    const selected = selectedIds(response);
    if (!selected) return result(false, { selected: [], invalid: true });
    const known = new Set(fields.options.map((o) => o.id));
    const unique = new Set(selected);
    if (unique.size !== selected.length || selected.some((id) => !known.has(id))) {
      return result(false, { selected, invalid: true });
    }
    const right = new Set(fields.options.filter((o) => o.correct).map((o) => o.id));
    const same =
      right.size > 0 && right.size === unique.size && [...right].every((id) => unique.has(id));
    return result(same, { selected, invalid: false });
  },
};
