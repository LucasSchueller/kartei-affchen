import { basicType, createRegistry, parseFields } from '@kartei/card-types';
import type { Card, Note } from '@kartei/core';
import { logActionError } from '../errors/logAction';

const registry = createRegistry([basicType]);

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export interface CardFaces {
  /** Markdown of the question side and the answer side. */
  front: string;
  back: string;
}

/**
 * Faces of a card. Basic: front/back, swapped for the reverse card (key `rev`).
 * Returns undefined for unknown types or invalid fields (the UI shows a notice).
 */
export function cardFaces(note: Note, card: Card): CardFaces | undefined {
  const def = registry.get(note.type);
  if (!def) return undefined;
  try {
    const fields = parseFields(def, note.fields, note.typeVersion) as Record<string, unknown>;
    const key = def.generateCards(fields).find((s) => s.ordinal === card.ordinal)?.key;
    const front = text(fields['front']);
    const back = text(fields['back']);
    return key === 'rev' ? { front: back, back: front } : { front, back };
  } catch (err) {
    logActionError('study', err);
    return undefined;
  }
}
