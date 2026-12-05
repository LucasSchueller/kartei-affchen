import { v5 as uuidv5, v7 as uuidv7 } from 'uuid';
import type { Id, IsoDateTime } from './schema/common.js';

/** New UUIDv7 (time-ordered, strictly increasing within one process). */
export function newId(): Id {
  return uuidv7();
}

/** Deterministic card id: UUIDv5(name = key, namespace = noteId). */
export function cardIdFor(noteId: Id, key: string): Id {
  return uuidv5(key, noteId);
}

export type Clock = () => Date;

/** Current time as ISO-8601 UTC with milliseconds. */
export function nowIso(clock: Clock = () => new Date()): IsoDateTime {
  return clock().toISOString();
}
