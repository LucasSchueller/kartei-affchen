import { describe, expect, it } from 'vitest';
import { createTrustMatcher, normalizeIp, TrustedProxyError } from './ip.js';

describe('normalizeIp', () => {
  it('keeps IPv4 and unwraps IPv4-mapped IPv6', () => {
    expect(normalizeIp('10.0.0.1')).toBe('10.0.0.1');
    expect(normalizeIp('::ffff:10.0.0.1')).toBe('10.0.0.1');
    expect(normalizeIp('::FFFF:0a00:0001')).toBe('10.0.0.1');
  });
  it('expands IPv6', () => {
    expect(normalizeIp('::1')).toBe('0000:0000:0000:0000:0000:0000:0000:0001');
    expect(normalizeIp('2001:DB8::5')).toBe('2001:0db8:0000:0000:0000:0000:0000:0005');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80:0000:0000:0000:0000:0000:0000:0001');
  });
  it('rejects garbage', () => {
    for (const bad of [
      '',
      'abc',
      '1.2.3',
      '1.2.3.4:80',
      '1.2.3.256',
      '[::1]',
      '::g',
      '1.2.3.4, 5.6.7.8',
    ]) {
      expect(normalizeIp(bad)).toBeNull();
    }
  });
});

describe('createTrustMatcher', () => {
  it('matches single addresses and networks', () => {
    const t = createTrustMatcher(['127.0.0.1', '10.0.0.0/8', '::1', 'fd00::/8']);
    expect(t('127.0.0.1')).toBe(true);
    expect(t('127.0.0.2')).toBe(false);
    expect(t('10.200.1.1')).toBe(true);
    expect(t('11.0.0.1')).toBe(false);
    expect(t('::1')).toBe(true);
    expect(t('fd12:3456::1')).toBe(true);
    expect(t('fe80::1')).toBe(false);
  });
  it('treats IPv4-mapped addresses like IPv4 in both directions', () => {
    const t = createTrustMatcher(['172.16.0.0/12', '::ffff:192.168.0.0/120']);
    expect(t('::ffff:172.17.0.2')).toBe(true);
    expect(t('172.17.0.2')).toBe(true);
    expect(t('192.168.0.9')).toBe(true);
    expect(t('::ffff:192.168.0.9')).toBe(true);
    expect(t('192.168.1.9')).toBe(false);
  });
  it('does not match invalid input', () => {
    expect(createTrustMatcher(['0.0.0.0/0'])('nonsense')).toBe(false);
  });
  it('rejects invalid entries', () => {
    for (const bad of [
      '',
      'x',
      '10.0.0.0/33',
      '::/129',
      '10.0.0.0/',
      '10.0.0.0/8/8',
      '10.0.0.0/-1',
      '::ffff:10.0.0.0/64',
    ]) {
      expect(() => createTrustMatcher([bad]), bad).toThrow(TrustedProxyError);
    }
  });
});
