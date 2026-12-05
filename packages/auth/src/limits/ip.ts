import { isIPv4, isIPv6 } from 'node:net';

/** Expands an IPv6 text address to 8 hextets; null if it cannot be parsed. */
function expandIpv6(ip: string): number[] | null {
  let addr = ip.split('%')[0] ?? ip;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (dotted?.[1]) {
    const o = dotted[1].split('.').map(Number);
    const hi = (((o[0] ?? 0) << 8) | (o[1] ?? 0)).toString(16);
    const lo = (((o[2] ?? 0) << 8) | (o[3] ?? 0)).toString(16);
    addr = addr.slice(0, addr.length - dotted[1].length) + `${hi}:${lo}`;
  }
  const [head = '', tail, extra] = addr.split('::');
  if (extra !== undefined) return null;
  const h = head === '' ? [] : head.split(':');
  const t = tail === undefined || tail === '' ? [] : tail.split(':');
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  if (fill < 0) return null;
  const groups = [...h, ...Array<string>(fill).fill('0'), ...t].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

/**
 * Rate limit key for a client IP: IPv4 as is, IPv6 reduced to its /64 prefix (one customer
 * usually owns a whole /64, so single addresses would let an attacker rotate freely).
 * IPv4-mapped IPv6 addresses count as the IPv4 address.
 */
export function ipRateKey(ip: string): string {
  const value = ip.trim().toLowerCase();
  if (!isIPv6(value) || isIPv4(value)) return value;
  const g = expandIpv6(value);
  if (!g) return value;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    const a = g[6] ?? 0;
    const b = g[7] ?? 0;
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `${g
    .slice(0, 4)
    .map((x) => x.toString(16))
    .join(':')}::/64`;
}
