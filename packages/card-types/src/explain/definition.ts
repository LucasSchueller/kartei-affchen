import { firstLine } from '../shared.js';
import type { CardTypeDefinition, FieldIssue } from '../types.js';
import { explainFieldsSchema, type ExplainFields } from './schema.js';

export const explainType: CardTypeDefinition<ExplainFields> = {
  id: 'explain',
  version: 1,
  labelKey: 'cardTypes.explain.label',
  icon: 'fileText',
  fieldsSchema: explainFieldsSchema,
  emptyFields: () => ({ prompt: '', answer: '', extra: '' }),
  generateCards: () => [{ ordinal: 1, key: 'q' }],
  summary: (fields, repeated) => firstLine(fields.prompt, repeated),
  faces: (fields) => {
    const extra = fields.extra.trim();
    return {
      front: fields.prompt,
      back: extra === '' ? fields.answer : `${fields.answer}\n\n${extra}`,
    };
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    if (fields.prompt.trim() === '') {
      issues.push({ path: 'prompt', messageKey: 'cardTypes.explain.validation.promptEmpty' });
    }
    if (fields.answer.trim() === '') {
      issues.push({ path: 'answer', messageKey: 'cardTypes.explain.validation.answerEmpty' });
    }
    return issues;
  },
};
