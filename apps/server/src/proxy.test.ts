import { describe, expect, it } from 'vitest';
import { createClientResolver } from './proxy.js';

const resolve = createClientResolver(['10.0.0.0/8', '::1', '172.18.0.2']);
const run = (remote: string | undefined, xff: string[] = [], proto: string[] = []) =>
  resolve({ remote, forwardedFor: xff, forwardedProto: proto });

describe('client IP resolution', () => {
  it('uses the socket address without proxy header', () => {
    expect(run('10.0.0.5').clientIp).toBe('10.0.0.5');
    expect(run('203.0.113.7').clientIp).toBe('203.0.113.7');
  });

  it('ignores forwarded headers from untrusted peers (spoofing)', () => {
    const r = run('203.0.113.7', ['1.1.1.1'], ['https']);
    expect(r).toEqual({ clientIp: '203.0.113.7', forwardedProto: 'http' });
  });

  it('takes the client from a trusted single proxy', () => {
    expect(run('10.0.0.5', ['198.51.100.9'], ['https'])).toEqual({
      clientIp: '198.51.100.9',
      forwardedProto: 'https',
    });
  });

  it('walks right to left past several trusted hops', () => {
    expect(run('10.0.0.5', ['198.51.100.9, 10.1.1.1, 10.2.2.2']).clientIp).toBe('198.51.100.9');
  });

  it('ignores client-supplied entries left of the first untrusted one', () => {
    expect(run('10.0.0.5', ['6.6.6.6, 198.51.100.9, 10.1.1.1']).clientIp).toBe('198.51.100.9');
  });

  it('handles multiple header lines', () => {
    expect(run('10.0.0.5', ['6.6.6.6', '198.51.100.9, 10.1.1.1']).clientIp).toBe('198.51.100.9');
  });

  it('falls back to remote for empty or missing header', () => {
    expect(run('10.0.0.5', ['']).clientIp).toBe('10.0.0.5');
    expect(run('10.0.0.5', []).clientIp).toBe('10.0.0.5');
    expect(run('10.0.0.5', ['  ']).clientIp).toBe('10.0.0.5');
  });

  it('uses the leftmost entry if all are trusted', () => {
    expect(run('10.0.0.5', ['10.9.9.9, 10.1.1.1']).clientIp).toBe('10.9.9.9');
  });

  it('stops at an invalid entry and returns the last trusted one', () => {
    expect(run('10.0.0.5', ['1.2.3.4, garbage, 10.1.1.1']).clientIp).toBe('10.1.1.1');
    expect(run('10.0.0.5', ['garbage']).clientIp).toBe('10.0.0.5');
    expect(run('10.0.0.5', ['1.2.3.4, ']).clientIp).toBe('10.0.0.5');
    expect(run('10.0.0.5', ['1.2.3.4:8080']).clientIp).toBe('10.0.0.5');
  });

  it('supports IPv6 and mapped addresses', () => {
    expect(run('::1', ['2001:db8::7']).clientIp).toBe('2001:0db8:0000:0000:0000:0000:0000:0007');
    expect(run('::ffff:10.0.0.5', ['198.51.100.9']).clientIp).toBe('198.51.100.9');
    expect(run('::ffff:203.0.113.7', ['1.1.1.1']).clientIp).toBe('203.0.113.7');
    expect(run('10.0.0.5', ['::ffff:198.51.100.9']).clientIp).toBe('198.51.100.9');
    expect(run('10.0.0.5', ['198.51.100.9, ::ffff:10.1.1.1']).clientIp).toBe('198.51.100.9');
  });

  it('handles a missing or invalid peer address', () => {
    expect(run(undefined, ['1.1.1.1']).clientIp).toBe('unknown');
    expect(run('weird', ['1.1.1.1']).clientIp).toBe('weird');
  });

  it('only accepts https/http proto from trusted peers', () => {
    expect(run('10.0.0.5', [], ['HTTPS']).forwardedProto).toBe('https');
    expect(run('10.0.0.5', [], ['javascript']).forwardedProto).toBe('http');
    expect(run('10.0.0.5', [], ['http, https']).forwardedProto).toBe('https');
    expect(run('203.0.113.7', [], ['https']).forwardedProto).toBe('http');
  });
});
