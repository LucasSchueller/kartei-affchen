import { describe, expect, it } from 'vitest';
import { dbErrorCode, isDbUnavailable } from './errors.js';

const coded = (code: string, message = 'x') => Object.assign(new Error(message), { code });
const wrapped = (cause: Error) => new Error('Failed query: select ... params: a@b.c', { cause });

describe('database error classification', () => {
  it('finds the code behind the Drizzle wrapper', () => {
    expect(dbErrorCode(wrapped(coded('23505')))).toBe('23505');
    expect(dbErrorCode(new Error('plain'))).toBeUndefined();
  });

  it('tells an outage from a failing query', () => {
    expect(isDbUnavailable(wrapped(coded('ECONNREFUSED')))).toBe(true);
    expect(isDbUnavailable(wrapped(coded('57P01')))).toBe(true);
    expect(isDbUnavailable(new Error('Connection terminated unexpectedly'))).toBe(true);
    expect(isDbUnavailable(new AggregateError([coded('ECONNREFUSED')]))).toBe(true);
    expect(isDbUnavailable(wrapped(coded('23505')))).toBe(false);
    expect(isDbUnavailable('57P01')).toBe(false);
  });
});
