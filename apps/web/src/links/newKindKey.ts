import { BUILTIN_LINK_KINDS, type LinkKindDef } from '@kartei/core';

const UMLAUTS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/**
 * Stable key of a new link kind, derived from its label. Links store the key, so nobody has to
 * think of one; it never changes afterwards and never collides with an existing kind.
 */
export function newKindKey(label: string, kinds: readonly LinkKindDef[]): string {
  const slug = label
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c] ?? c)
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = /^[a-z]/.test(slug) ? slug : slug === '' ? 'art' : `art-${slug}`;
  const taken = new Set([...BUILTIN_LINK_KINDS, ...kinds].map((k) => k.key.toLowerCase()));
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  return key;
}
