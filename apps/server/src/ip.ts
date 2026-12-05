import { BlockList, isIP } from 'node:net';

/**
 * Parses an IPv6 literal (no brackets, optional zone id) into 16 bytes.
 * Returns null for anything that is not a valid IPv6 address.
 */
function parseIPv6(input: string): number[] | null {
  let text = input;
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  if (isIP(text) !== 6) return null;

  let tail: number[] = [];
  const lastColon = text.lastIndexOf(':');
  const lastPart = text.slice(lastColon + 1);
  if (lastPart.includes('.')) {
    tail = lastPart.split('.').map(Number);
    text = `${text.slice(0, lastColon + 1)}0:0`;
  }

  const [headText = '', tailText] = text.split('::');
  const toGroups = (s: string): number[] =>
    s === '' ? [] : s.split(':').map((g) => parseInt(g, 16));
  const head = toGroups(headText);
  const rest = tailText === undefined ? [] : toGroups(tailText);
  const groups =
    tailText === undefined
      ? head
      : [...head, ...Array<number>(8 - head.length - rest.length).fill(0), ...rest];
  if (groups.length !== 8) return null;

  const bytes = groups.flatMap((g) => [(g >> 8) & 0xff, g & 0xff]);
  if (tail.length === 4) bytes.splice(12, 4, ...tail);
  return bytes;
}

function isMapped(bytes: number[]): boolean {
  return bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
}

/**
 * Canonical textual form of an IP address: dotted quad for IPv4 and
 * IPv4-mapped IPv6 (`::ffff:a.b.c.d`), fully expanded lowercase hex for IPv6.
 * Returns null if the input is not a valid IP address.
 */
export function normalizeIp(input: string): string | null {
  const text = input.trim();
  if (isIP(text) === 4) return text;
  const bytes = parseIPv6(text);
  if (!bytes) return null;
  if (isMapped(bytes)) return bytes.slice(12).join('.');
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push((((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0)).toString(16).padStart(4, '0'));
  }
  return groups.join(':');
}

export class TrustedProxyError extends Error {}

/** Builds a matcher from a list of IPs / CIDR networks (IPv4, IPv6, IPv4-mapped). */
export function createTrustMatcher(entries: readonly string[]): (ip: string) => boolean {
  const list = new BlockList();
  for (const entry of entries) {
    const [address = '', prefixText, ...extra] = entry.split('/');
    const fail = (): never => {
      throw new TrustedProxyError(`invalid entry "${entry}"`);
    };
    if (extra.length > 0) fail();
    const normalized = normalizeIp(address);
    if (normalized === null) return fail();
    const isV4 = isIP(normalized) === 4;
    const wasV6 = isIP(address.trim()) === 6;
    if (prefixText === undefined) {
      list.addAddress(normalized, isV4 ? 'ipv4' : 'ipv6');
      continue;
    }
    if (!/^\d{1,3}$/.test(prefixText)) fail();
    let prefix = Number(prefixText);
    if (isV4 && wasV6) {
      // IPv4-mapped network, e.g. ::ffff:10.0.0.0/104 -> 10.0.0.0/8
      if (prefix < 96 || prefix > 128) fail();
      prefix -= 96;
    } else if (prefix > (isV4 ? 32 : 128)) {
      fail();
    }
    list.addSubnet(normalized, prefix, isV4 ? 'ipv4' : 'ipv6');
  }
  return (ip) => {
    const normalized = normalizeIp(ip);
    if (normalized === null) return false;
    return list.check(normalized, isIP(normalized) === 4 ? 'ipv4' : 'ipv6');
  };
}
