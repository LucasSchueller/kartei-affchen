import { describe, expect, it } from 'vitest';
import { ipRateKey } from './ip.js';

describe('ipRateKey', () => {
  it('keeps IPv4 and maps IPv4-mapped IPv6 to IPv4', () => {
    expect(ipRateKey('203.0.113.7')).toBe('203.0.113.7');
    expect(ipRateKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('reduces IPv6 to the /64 prefix regardless of notation', () => {
    const a = ipRateKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(a).toBe('2001:db8:1:2::/64');
    expect(ipRateKey('2001:DB8:1:2::1')).toBe(a);
    expect(ipRateKey('2001:db8:1:2:ffff::')).toBe(a);
    expect(ipRateKey('2001:db8:1:3::1')).not.toBe(a);
  });
});
