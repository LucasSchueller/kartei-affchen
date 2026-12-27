import { describe, expect, it } from 'vitest';
import { applyFailure, EMPTY_LOCK, lockRemaining, type LockState } from './policy.js';

const T0 = new Date('2026-01-01T12:00:00Z');
const at = (seconds: number): Date => new Date(T0.getTime() + seconds * 1000);

function failTimes(n: number, start: LockState = EMPTY_LOCK, now: Date = T0): LockState {
  let s = start;
  for (let i = 0; i < n; i++) s = applyFailure(s, now);
  return s;
}

describe('applyFailure', () => {
  it('does not lock before the 10th failure', () => {
    const s = failTimes(9);
    expect(s.failures).toBe(9);
    expect(s.lockedUntil).toBeNull();
    expect(lockRemaining(s, T0)).toBe(0);
  });

  it('locks 5 minutes at the 10th failure, then grows 10/20/40/60/60 minutes', () => {
    let s = failTimes(10);
    expect(lockRemaining(s, T0)).toBe(300);
    const minutes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const now = s.lockedUntil as Date; // lock just ended
      s = applyFailure(s, now);
      minutes.push(lockRemaining(s, now) / 60);
    }
    expect(minutes).toEqual([10, 20, 40, 60, 60]);
  });

  it('attempts already under way when the lock falls do not raise it further', () => {
    expect(failTimes(16)).toEqual({ ...failTimes(10), failures: 16 });
  });

  it('starts over after 24 hours without a failure', () => {
    const locked = failTimes(10);
    expect(locked.level).toBe(1);
    const s = applyFailure(locked, at(24 * 3600));
    expect(s.failures).toBe(1);
    expect(s.level).toBe(0);
    expect(s.lockedUntil).toBeNull();
  });

  it('keeps the count within 24 hours', () => {
    const s = applyFailure(failTimes(9), at(24 * 3600 - 1));
    expect(s.failures).toBe(10);
    expect(s.lockedUntil).not.toBeNull();
  });
});

describe('lockRemaining', () => {
  const locked = failTimes(10);
  it('rounds up and is 0 exactly at the end and afterwards', () => {
    expect(lockRemaining(locked, at(299.5))).toBe(1);
    expect(lockRemaining(locked, at(300))).toBe(0);
    expect(lockRemaining(locked, at(301))).toBe(0);
  });
});
