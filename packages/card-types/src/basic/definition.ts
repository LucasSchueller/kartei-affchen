import type { CardSpec, CardTypeDefinition } from '../types.js';
import { basicFieldsSchema, type BasicFields } from './schema.js';

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/, 1)[0] ?? '';
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export const basicType: CardTypeDefinition<BasicFields> = {
  id: 'basic',
  version: 1,
  labelKey: 'cardTypes.basic.label',
  icon: 'fileText',
  fieldsSchema: basicFieldsSchema,
  emptyFields: () => ({ front: '', back: '', reverse: false }),
  generateCards: (fields) => {
    const cards: CardSpec[] = [{ ordinal: 1, key: 'fwd' }];
    if (fields.reverse) cards.push({ ordinal: 2, key: 'rev' });
    return cards;
  },
  summary: (fields) => firstLine(fields.front),
  // Key `rev` swaps the sides; every other key shows front/back as stored.
  faces: (fields, card) => {
    const front = text(fields.front);
    const back = text(fields.back);
    return card.key === 'rev' ? { front: back, back: front } : { front, back };
  },
  validate: (fields) =>
    text(fields.front).trim() === ''
      ? [{ path: 'front', messageKey: 'note.validation.frontEmpty' }]
      : [],
};
