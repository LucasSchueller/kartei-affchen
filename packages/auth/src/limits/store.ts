import { sql } from 'drizzle-orm';
import type { Db } from '@kartei/db';
import { deriveKey, hmacHex } from '../crypto.js';
import { applyFailure, EMPTY_LOCK, lockRemaining, type LockState } from './policy.js';
import type { LimitResult, LimitRule } from './rules.js';

export interface AuthLimiter {
  /** Counts one request; `rawKey` (IP or address) is stored only as an HMAC. */
  hit(rule: LimitRule, rawKey: string): Promise<LimitResult>;
  checkLock(email: string): Promise<LimitResult>;
  recordFailure(email: string): Promise<LockState>;
  reset(email: string): Promise<void>;
  /** Hex HMAC of lower(trim(email)). */
  subject(email: string): string;
}

interface LockRow extends Record<string, unknown> {
  failures: number;
  level: number;
  // drizzle's pg driver returns timestamps from raw queries as strings
  locked_until: string | Date | null;
  last_failure_at: string | Date | null;
}

const toDate = (v: string | Date | null): Date | null => (v === null ? null : new Date(v));

function toState(row: LockRow): LockState {
  return {
    failures: row.failures,
    level: row.level,
    lockedUntil: toDate(row.locked_until),
    lastFailureAt: toDate(row.last_failure_at),
  };
}

export function createAuthLimiter(o: { db: Db; secret: string; now?: () => Date }): AuthLimiter {
  const { db } = o;
  const now = o.now ?? (() => new Date());
  const key = deriveKey(o.secret, 'limits');
  const subject = (email: string): string => hmacHex(key, email.trim().toLowerCase());

  return {
    subject,

    async hit(rule, rawKey) {
      // The rule name in the key keeps counters of different rules apart.
      const rowKey = `${rule.name}:${hmacHex(key, rawKey.trim().toLowerCase())}`;
      const res = await db.execute<{ hits: number; retry: number }>(sql`
        INSERT INTO auth_rate_limit AS r (key, window_start, hits)
        VALUES (${rowKey}, now(), 1)
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE WHEN r.window_start <= now() - make_interval(secs => ${rule.windowSeconds})
                      THEN 1 ELSE r.hits + 1 END,
          window_start = CASE WHEN r.window_start <= now() - make_interval(secs => ${rule.windowSeconds})
                              THEN now() ELSE r.window_start END
        RETURNING hits,
          GREATEST(1, ceil(extract(epoch FROM (window_start + make_interval(secs => ${rule.windowSeconds}) - now()))))::int AS retry`);
      const row = res.rows[0];
      if (!row) throw new Error('rate limit upsert returned no row');
      return row.hits <= rule.limit
        ? { allowed: true }
        : { allowed: false, retryAfterSeconds: row.retry };
    },

    async checkLock(email) {
      const res = await db.execute<LockRow>(
        sql`SELECT failures, level, locked_until, last_failure_at
            FROM auth_lockout WHERE subject = ${subject(email)}`,
      );
      const row = res.rows[0];
      if (!row) return { allowed: true };
      const remaining = lockRemaining(toState(row), now());
      return remaining > 0 ? { allowed: false, retryAfterSeconds: remaining } : { allowed: true };
    },

    async recordFailure(email) {
      const id = subject(email);
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO auth_lockout (subject) VALUES (${id}) ON CONFLICT (subject) DO NOTHING`,
        );
        // The row lock serializes concurrent failures so none is lost.
        const res = await tx.execute<LockRow>(
          sql`SELECT failures, level, locked_until, last_failure_at
              FROM auth_lockout WHERE subject = ${id} FOR UPDATE`,
        );
        const row = res.rows[0];
        const next = applyFailure(row ? toState(row) : EMPTY_LOCK, now());
        await tx.execute(sql`UPDATE auth_lockout
          SET failures = ${next.failures}, level = ${next.level},
              locked_until = ${next.lockedUntil?.toISOString() ?? null}::timestamptz,
              last_failure_at = ${next.lastFailureAt?.toISOString() ?? null}::timestamptz
          WHERE subject = ${id}`);
        return next;
      });
    },

    async reset(email) {
      await db.execute(sql`DELETE FROM auth_lockout WHERE subject = ${subject(email)}`);
    },
  };
}
