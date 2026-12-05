import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { isCommonPassword } from './common-passwords.js';

/** Password length in characters (ADR 0012 section 3, decision Lucas 2026-12-05). */
export const PASSWORD_MIN = 7;
export const PASSWORD_MAX = 128;

export type PasswordProblem = 'too_short' | 'too_long' | 'common';

/** Checks a new password against the length limits and the embedded list of common passwords. */
export function checkPasswordPolicy(password: string): PasswordProblem | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN) return 'too_short';
  if (length > PASSWORD_MAX) return 'too_long';
  if (isCommonPassword(password)) return 'common';
  return null;
}

export interface Argon2Params {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

/** OWASP minimum for Argon2id: m = 19 MiB, t = 2, p = 1. */
export const ARGON2_PARAMS: Argon2Params = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

/** Hash kernel, replaceable in tests to observe concurrency. */
export interface HashCore {
  hash(password: string, params: Argon2Params): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

const nativeCore: HashCore = {
  // The default algorithm of @node-rs/argon2 is Argon2id (asserted by the PHC prefix in tests).
  hash: (password, params) => argonHash(password, params),
  verify: (hash, password) => argonVerify(hash, password),
};

export function createPasswordHasher(
  o: { concurrency?: number; params?: Argon2Params; core?: HashCore } = {},
): PasswordHasher {
  const concurrency = o.concurrency ?? 2;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('concurrency must be a positive integer');
  }
  const params = o.params ?? ARGON2_PARAMS;
  const core = o.core ?? nativeCore;

  let active = 0;
  const waiting: Array<() => void> = [];
  async function limited<T>(fn: () => Promise<T>): Promise<T> {
    // A finishing task hands its slot directly to the next waiter, so `active` stays accurate.
    if (active >= concurrency) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active += 1;
    }
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  }

  return {
    async hash(password) {
      const length = [...password].length;
      if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
        throw new RangeError(`password must have ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
      }
      return limited(() => core.hash(password, params));
    },
    async verify(hash, password) {
      // Overlong input is rejected without Argon2 cost (cheap DoS guard).
      if ([...password].length > PASSWORD_MAX) return false;
      try {
        return await limited(() => core.verify(hash, password));
      } catch {
        // A malformed hash string counts as a failed check.
        return false;
      }
    },
  };
}
