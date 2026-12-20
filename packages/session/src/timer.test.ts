import { describe, expect, it } from 'vitest';
import {
  breakDue,
  breakOver,
  extendBreak,
  pomodoroConfigFrom,
  remainingMs,
  resumeTimer,
  skipBreak,
  startBreak,
  startWork,
} from './timer.js';

/** ADR 0019 section 7: pure Pomodoro logic with an injected clock. */
const T0 = new Date('2030-06-15T10:00:00.000Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const cfg = { workMs: 50 * 60_000, breakMs: 20 * 60_000 };

describe('pomodoro timer', () => {
  it('converts the preset minutes and treats null as off', () => {
    expect(pomodoroConfigFrom({ pomodoroWork: 50, pomodoroBreak: 20 })).toEqual(cfg);
    expect(pomodoroConfigFrom(null)).toBeNull();
  });

  it('the break is due when the work time is over, not before', () => {
    const t = startWork(cfg, T0);
    expect(breakDue(t, at(49))).toBe(false);
    expect(remainingMs(t, at(40))).toBe(10 * 60_000);
    expect(breakDue(t, at(50))).toBe(true);
    expect(remainingMs(t, at(90))).toBe(0);
  });

  it('runs on wall-clock time: the rest after a long absence is derived from the start', () => {
    const b = startBreak(startWork(cfg, T0), at(50));
    expect(remainingMs(b, at(60))).toBe(10 * 60_000);
    expect(breakOver(b, at(70))).toBe(true);
    expect(resumeTimer(b, at(65))).toEqual(b);
    expect(resumeTimer(b, at(80))).toMatchObject({
      phase: 'work',
      startedAt: at(80).toISOString(),
    });
  });

  it('skipping starts the next work phase; extending adds 5 minutes to a break only', () => {
    const b = startBreak(startWork(cfg, T0), at(50));
    expect(remainingMs(extendBreak(b), at(50))).toBe(25 * 60_000);
    expect(skipBreak(b, at(52))).toMatchObject({ phase: 'work', lengthMs: cfg.workMs });
    const w = startWork(cfg, T0);
    expect(extendBreak(w)).toEqual(w);
  });
});
