import { describe, expect, it } from 'vitest';
import { KarteiError, isKarteiError, toKarteiError } from './errors.js';

describe('KarteiError', () => {
  it('carries code, retryable, cause and details', () => {
    const cause = new Error('inner');
    const e = new KarteiError('storage_quota', 'full', {
      cause,
      retryable: true,
      details: { n: 1 },
    });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('KarteiError');
    expect(e.code).toBe('storage_quota');
    expect(e.retryable).toBe(true);
    expect(e.cause).toBe(cause);
    expect(e.details).toEqual({ n: 1 });
  });

  it('defaults to not retryable without details', () => {
    const e = new KarteiError('gone', 'x');
    expect(e.retryable).toBe(false);
    expect(e.details).toBeUndefined();
  });

  it('isKarteiError discriminates', () => {
    expect(isKarteiError(new KarteiError('gone', 'x'))).toBe(true);
    expect(isKarteiError(new Error('x'))).toBe(false);
    expect(isKarteiError('x')).toBe(false);
  });

  it('toKarteiError keeps a KarteiError', () => {
    const e = new KarteiError('stale', 'x');
    expect(toKarteiError(e)).toBe(e);
  });

  it('toKarteiError wraps Error, string and undefined as unknown', () => {
    const inner = new Error('boom');
    const a = toKarteiError(inner);
    expect([a.code, a.message, a.cause, a.retryable]).toEqual(['unknown', 'boom', inner, false]);
    const b = toKarteiError('text');
    expect([b.code, b.message]).toEqual(['unknown', 'text']);
    const c = toKarteiError(undefined);
    expect(c.code).toBe('unknown');
    expect(c.message.length).toBeGreaterThan(0);
  });
});
