import { IsoDateTimeSchema, type IsoDateTime } from '@kartei/core';
import { z } from 'zod';

/**
 * Pomodoro timer state (ADR 0019 section 7). Pure functions over wall-clock times: the clock is
 * always passed in, nothing here reads `Date.now()`, so the state survives resuming and reloading.
 */
export const PomodoroStateSchema = z.looseObject({
  phase: z.enum(['work', 'break']),
  startedAt: IsoDateTimeSchema,
  /** Length of the current phase (a break grows with `extendBreak`). */
  lengthMs: z.number().positive(),
  /** Lengths of the next phases; kept so the cycle continues after a resume. */
  workMs: z.number().positive(),
  breakMs: z.number().positive(),
});
export type PomodoroState = z.infer<typeof PomodoroStateSchema>;

export interface PomodoroConfig {
  workMs: number;
  breakMs: number;
}

export const EXTEND_BREAK_MS = 5 * 60_000;

/** From `PresetSettings.timer` (minutes); null = timer off. */
export function pomodoroConfigFrom(
  timer: { pomodoroWork: number; pomodoroBreak: number } | null | undefined,
): PomodoroConfig | null {
  if (!timer) return null;
  return {
    workMs: Math.round(timer.pomodoroWork * 60_000),
    breakMs: Math.round(timer.pomodoroBreak * 60_000),
  };
}

const at = (iso: IsoDateTime | Date): number =>
  iso instanceof Date ? iso.getTime() : Date.parse(iso);

export function startWork(cfg: PomodoroConfig, now: Date): PomodoroState {
  return {
    phase: 'work',
    startedAt: now.toISOString(),
    lengthMs: cfg.workMs,
    workMs: cfg.workMs,
    breakMs: cfg.breakMs,
  };
}

/** Milliseconds left in the current phase, never negative. */
export function remainingMs(t: PomodoroState, now: Date): number {
  return Math.max(0, at(t.startedAt) + t.lengthMs - now.getTime());
}

/** Work time is over: finish the current card, then call `startBreak`. */
export function breakDue(t: PomodoroState, now: Date): boolean {
  return t.phase === 'work' && remainingMs(t, now) === 0;
}

/** The break time is used up (the user still decides when to continue). */
export function breakOver(t: PomodoroState, now: Date): boolean {
  return t.phase === 'break' && remainingMs(t, now) === 0;
}

export function startBreak(t: PomodoroState, now: Date): PomodoroState {
  return { ...t, phase: 'break', startedAt: now.toISOString(), lengthMs: t.breakMs };
}

/** Ends the break (or skips it) and begins the next work phase now. */
export function skipBreak(t: PomodoroState, now: Date): PomodoroState {
  return { ...t, phase: 'work', startedAt: now.toISOString(), lengthMs: t.workMs };
}

/** "Extend break by 5 minutes"; only a break can be extended. */
export function extendBreak(t: PomodoroState, ms: number = EXTEND_BREAK_MS): PomodoroState {
  return t.phase === 'break' ? { ...t, lengthMs: t.lengthMs + ms } : t;
}

/**
 * State after resuming: a break that ran out while the app was closed is over, the next work
 * phase starts now. A work phase just continues by the wall clock.
 */
export function resumeTimer(t: PomodoroState, now: Date): PomodoroState {
  return breakOver(t, now) ? skipBreak(t, now) : t;
}
