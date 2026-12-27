/**
 * How a deck icon is stored: `<pack>:<name>` for an icon of a bundled pack. Any other text is
 * shown as it is (emojis and short texts from before the packs existed).
 */
export const PACK_IDS = ['hi', 'ph', 'fe'] as const;
export type PackId = (typeof PACK_IDS)[number];

export interface IconRef {
  pack: PackId;
  name: string;
}

const REF = /^(hi|ph|fe):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function parseIconRef(value: string): IconRef | null {
  const match = REF.exec(value);
  return match ? { pack: match[1] as PackId, name: match[2]! } : null;
}

export function formatIconRef(ref: IconRef): string {
  return `${ref.pack}:${ref.name}`;
}

/** Drawings are split into files of about 120 KB so that one deck tile never loads a whole pack. */
export const SHARD_COUNTS: Readonly<Record<PackId, number>> = { hi: 8, ph: 8, fe: 24 };

/** File of an icon (FNV-1a over the name). `scripts/generate.mjs` uses the same function. */
export function shardOf({ pack, name }: IconRef): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193) >>> 0;
  }
  return hash % SHARD_COUNTS[pack];
}
