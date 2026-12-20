import { parseFields } from '@kartei/card-types';
import type { Note } from '@kartei/core';
import { cardTypeRegistry } from '../card-types/registry';

/** One-line title of a note from its card type's `summary()`; undefined if it cannot be read. */
export function noteTitle(note: Note): string | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def) return undefined;
  try {
    const text = def.summary(parseFields(def, note.fields, note.typeVersion)).trim();
    return text === '' ? undefined : text;
  } catch {
    // An unreadable note is still a valid link target; the caller shows a neutral title.
    return undefined;
  }
}
