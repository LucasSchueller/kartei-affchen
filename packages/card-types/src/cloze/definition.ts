import { clozeHints, clozeNumbers, clozeToPlain } from '@kartei/content';
import type { CardSpec, CardTypeDefinition, FieldIssue } from '../types.js';
import { titleLines } from '../shared.js';
import { clozeFieldsSchema, type ClozeFields } from './schema.js';

const SUMMARY_MAX = 120;
const NUMBERED_KEY = /^c(\d+)$/;

/** Card specs: `c<N>` per cloze number (ordinal N), or the single card `all` in `single` mode. */
function generate(fields: ClozeFields): CardSpec[] {
  if (fields.mode === 'single') return [{ ordinal: 1, key: 'all' }];
  return clozeNumbers(fields.text).map((n) => ({ ordinal: n, key: `c${n}` }));
}

export const clozeType: CardTypeDefinition<ClozeFields> = {
  id: 'cloze',
  version: 1,
  labelKey: 'cardTypes.cloze.label',
  icon: 'textCursor',
  fieldsSchema: clozeFieldsSchema,
  emptyFields: () => ({ text: '', mode: 'perCloze' }),
  generateCards: generate,
  summary: (fields, repeated) => {
    const plain = titleLines(clozeToPlain(fields.text, { reveal: true }), repeated)
      .join(' ')
      .replace(/\s+/g, ' ');
    return plain.length > SUMMARY_MAX ? `${plain.slice(0, SUMMARY_MAX - 1)}…` : plain;
  },
  // Both sides carry the full text; `cloze.active` tells the renderer which clozes are hidden
  // on the front and revealed on the back. `single` (key `all`) reveals all clozes together.
  faces: (fields, card) => {
    // Orphaned cards (key no longer generated) hide every cloze, so nothing is revealed.
    const m = NUMBERED_KEY.exec(card.key);
    const known = generate(fields).some((s) => s.key === card.key);
    const active = m && known ? [Number(m[1])] : ('all' as const);
    return { front: fields.text, back: fields.text, cloze: { active } };
  },
  hidden: (fields) => {
    const hints = clozeHints(fields.text);
    return hints.length > 0 ? [{ labelKey: 'cardTypes.cloze.hints', text: hints.join(', ') }] : [];
  },
  validate: (fields) => {
    const issues: FieldIssue[] = [];
    if (clozeNumbers(fields.text).length === 0) {
      issues.push({ path: 'text', messageKey: 'cardTypes.cloze.validation.noCloze' });
    }
    return issues;
  },
};
