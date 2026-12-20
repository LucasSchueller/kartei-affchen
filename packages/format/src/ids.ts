import { v5 as uuidv5 } from 'uuid';

/** Fixed UUIDv5 namespace for ids derived from readable package ids. Never change it. */
export const LERNPAKET_NAMESPACE = '3f6c2b8e-9d41-5a7e-8c05-b1e7d2a94f36';

export type LocalIdKind =
  | 'deck'
  | 'note'
  | 'preset'
  | 'source'
  | 'media'
  | 'glossary'
  | 'glossaryEntry'
  | 'link'
  | 'exam'
  | 'dayPlan';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Local id for an id from a package: a UUID is kept (lower case), anything else
 * becomes `uuidv5("<kind>:<raw>", LERNPAKET_NAMESPACE)`, so readable pipeline ids
 * are stable across imports.
 */
export function localId(kind: LocalIdKind, raw: string): string {
  return UUID.test(raw) ? raw.toLowerCase() : uuidv5(`${kind}:${raw}`, LERNPAKET_NAMESPACE);
}
