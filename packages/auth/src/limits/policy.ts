export interface LockState {
  failures: number;
  level: number;
  lockedUntil: Date | null;
  lastFailureAt: Date | null;
}

export interface LockPolicy {
  /** Failures in a row before the first lock. */
  threshold: number;
  baseSeconds: number;
  maxSeconds: number;
  /** Without a failure for this long, the state starts over. */
  resetAfterSeconds: number;
}

/** ADR 0012 section 4: from 10 failures, 5/10/20/40/60/60 ... minutes, reset after 24 h. */
export const LOCK_POLICY: LockPolicy = {
  threshold: 10,
  baseSeconds: 300,
  maxSeconds: 3600,
  resetAfterSeconds: 86_400,
};

export const EMPTY_LOCK: LockState = {
  failures: 0,
  level: 0,
  lockedUntil: null,
  lastFailureAt: null,
};

/** Pure: state after one more failed attempt at `now`. */
export function applyFailure(s: LockState, now: Date, p: LockPolicy = LOCK_POLICY): LockState {
  // Attempts already under way when the lock fell: they must not raise it to the next levels.
  if (lockRemaining(s, now) > 0) return { ...s, failures: s.failures + 1, lastFailureAt: now };
  const stale =
    s.lastFailureAt !== null &&
    now.getTime() - s.lastFailureAt.getTime() >= p.resetAfterSeconds * 1000;
  const base = stale ? EMPTY_LOCK : s;
  const failures = base.failures + 1;
  if (failures < p.threshold) {
    return { failures, level: base.level, lockedUntil: base.lockedUntil, lastFailureAt: now };
  }
  const level = base.level + 1;
  // Cap the exponent so the product stays finite for absurd levels.
  const seconds = Math.min(p.baseSeconds * 2 ** Math.min(level - 1, 30), p.maxSeconds);
  return {
    failures,
    level,
    lockedUntil: new Date(now.getTime() + seconds * 1000),
    lastFailureAt: now,
  };
}

/** Seconds until the lock ends, rounded up; 0 when free. */
export function lockRemaining(s: LockState, now: Date): number {
  if (s.lockedUntil === null) return 0;
  const ms = s.lockedUntil.getTime() - now.getTime();
  return ms > 0 ? Math.ceil(ms / 1000) : 0;
}
