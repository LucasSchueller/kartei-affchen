import { createHash } from 'node:crypto';
import type { DBAdapter } from 'better-auth';

/** SHA-256 hex of a session token; only this value is stored in `auth_session.token`. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

interface Args {
  model?: string;
  where?: Array<{ field: string; value: unknown }>;
  data?: Record<string, unknown>;
  update?: Record<string, unknown>;
}

/**
 * Wraps Better Auth's database adapter so session tokens are stored as SHA-256 hashes.
 * Better Auth keeps working with the plain token (cookie value): queries by token are
 * rewritten to the hash, and returned rows get the plain token back. Rows read without a
 * token filter (session lists) keep the hash, which is useless as a credential.
 */
export function withHashedSessionTokens(inner: DBAdapter): DBAdapter {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (prop === 'transaction' && typeof value === 'function') {
        return (cb: (trx: DBAdapter) => Promise<unknown>) =>
          (value as (cb: (trx: DBAdapter) => Promise<unknown>) => Promise<unknown>).call(
            target,
            (trx) => cb(withHashedSessionTokens(trx)),
          );
      }
      if (typeof value !== 'function') return value;
      return async (arg: unknown, ...rest: unknown[]) => {
        const fn = value as (...a: unknown[]) => Promise<unknown>;
        const a = arg as Args | undefined;
        if (!a || typeof a !== 'object' || a.model !== 'session') {
          return fn.call(target, arg, ...rest);
        }
        const plainByHash = new Map<string, string>();
        const toHash = (token: string): string => {
          const h = hashSessionToken(token);
          plainByHash.set(h, token);
          return h;
        };
        const next: Args = { ...a };
        if (a.where) {
          next.where = a.where.map((w) => {
            if (w.field !== 'token') return w;
            if (typeof w.value === 'string') return { ...w, value: toHash(w.value) };
            if (Array.isArray(w.value)) {
              return { ...w, value: w.value.map((t) => toHash(String(t))) };
            }
            return w;
          });
        }
        for (const key of ['data', 'update'] as const) {
          const part = a[key];
          if (part && typeof part.token === 'string') {
            next[key] = { ...part, token: toHash(part.token) };
          }
        }
        const restore = (row: unknown): unknown => {
          if (row && typeof row === 'object' && 'token' in row) {
            const token = row.token;
            if (typeof token === 'string') {
              return { ...row, token: plainByHash.get(token) ?? token };
            }
          }
          return row;
        };
        const result = await fn.call(target, next, ...rest);
        return Array.isArray(result) ? result.map(restore) : restore(result);
      };
    },
  });
}
