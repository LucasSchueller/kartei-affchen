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

/**
 * Fixed device id of all review logs written by imports (ADR 0015); never change. Statistics
 * use it to tell imported history from logs of a real device.
 */
export const ANKI_IMPORT_DEVICE_ID = 'f1c3b7a0-4d52-5e86-9a1b-6c0d2e9f7a34';
