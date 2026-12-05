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

/** Fixed namespace for deterministic DayPlan ids (never change). */
const DAY_PLAN_NAMESPACE = 'b5a1f1c2-6d0e-5c3a-9f47-2e8d4a7c1b90';

/** Deterministic DayPlan id: one plan per date, same id on every device. */
export function dayPlanIdFor(date: string): Id {
  return uuidv5(date, DAY_PLAN_NAMESPACE);
}

export type Clock = () => Date;

/** Current time as ISO-8601 UTC with milliseconds. */
export function nowIso(clock: Clock = () => new Date()): IsoDateTime {
  return clock().toISOString();
}
