import { firstLine, listItem } from '../shared.js';
import type { CardTypeDefinition, FieldIssue } from '../types.js';
import { mnemonicFieldsSchema, type MnemonicFields } from './schema.js';

const head = (fields: MnemonicFields): string =>
  [`**${fields.word}**`, fields.prompt].filter((p) => p.trim() !== '').join('\n\n');

export const mnemonicType: CardTypeDefinition<MnemonicFields> = {
  id: 'mnemonic',
  version: 1,
  labelKey: 'cardTypes.mnemonic.label',
  icon: 'caseSensitive',
  fieldsSchema: mnemonicFieldsSchema,
  emptyFields: () => ({ word: '', prompt: '', letters: [{ id: 'a', letter: '', meaning: '' }] }),
  generateCards: () => [{ ordinal: 1, key: 'all' }],
  summary: (fields, repeated) => firstLine(fields.word, repeated),
  faces: (fields) => ({
    front: [head(fields), '', ...fields.letters.map((l) => listItem(l.letter))].join('\n'),
    back: fields.letters.map((l) => listItem(`**${l.letter}:** ${l.meaning}`)).join('\n'),
  }),
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    const key = 'cardTypes.mnemonic.validation';
    if (fields.word.trim() === '') issues.push({ path: 'word', messageKey: `${key}.wordEmpty` });
    if (fields.letters.length === 0) {
      issues.push({ path: 'letters', messageKey: `${key}.noLetters` });
    }
    fields.letters.forEach((l, i) => {
      if (l.letter.trim() === '') {
        issues.push({ path: `letters.${i}.letter`, messageKey: `${key}.letterEmpty` });
      }
      if (l.meaning.trim() === '') {
        issues.push({ path: `letters.${i}.meaning`, messageKey: `${key}.meaningEmpty` });
      }
    });
    return issues;
  },
  subItems: (fields) => fields.letters.map((l) => ({ id: l.id, label: l.letter })),
};
