import { describe, expect, it } from 'vitest';
import { httpFailure } from './errors.js';

const coded = (code: string) => Object.assign(new Error('x'), { code });

describe('httpFailure', () => {
  it('answers a database outage with 503 and a waiting time', () => {
    const wrapped = new Error('Failed query', { cause: coded('ECONNREFUSED') });
    expect(httpFailure(wrapped)).toEqual({ status: 503, error: 'unavailable', retryAfter: 10 });
  });
  it('answers a full disk with 507', () => {
    expect(httpFailure(coded('ENOSPC'))).toEqual({ status: 507, error: 'storage_full' });
    expect(httpFailure(new Error('q', { cause: coded('53100') })).status).toBe(507);
  });
  it('keeps everything else a defect', () => {
    expect(httpFailure(coded('23505'))).toEqual({ status: 500, error: 'internal_error' });
    expect(httpFailure('text').status).toBe(500);
  });
});
