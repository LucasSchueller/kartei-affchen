import { MONKEY_ART } from './aeffchenArt.js';

/** Things the monkey can wear. The order is the order in which the levels bring them. */
export const OUTFITS = {
  flower:
    '<g transform="translate(140 42)"><circle cx="0" cy="-9" r="7" fill="#F2A0B5"/><circle cx="8.5" cy="-3" r="7" fill="#F2A0B5"/><circle cx="5.3" cy="7.3" r="7" fill="#F2A0B5"/><circle cx="-5.3" cy="7.3" r="7" fill="#F2A0B5"/><circle cx="-8.5" cy="-3" r="7" fill="#F2A0B5"/><circle r="5.5" fill="#F2C14E"/></g>',
  leaf: '<path d="M100 36 C100 26 101 20 104 14" stroke="#2F7D4F" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M103 17 C108 2 126 -2 136 4 C132 18 116 24 103 17Z" fill="#57B37A"/><path d="M102 22 C94 10 80 10 72 17 C78 28 92 30 102 22Z" fill="#3F9A63"/>',
  headband:
    '<path d="M46.5 60 Q100 26 153.5 60 L156 70 Q100 38 44 70Z" fill="#D9483B"/><path d="M151 58 L172 50 L168 62 L178 70 L154 70Z" fill="#B8372C"/>',
  bow: '<g transform="translate(100 128)"><path d="M0 0 L-24 -12 Q-29 0 -24 12Z" fill="#6A5BD6"/><path d="M0 0 L24 -12 Q29 0 24 12Z" fill="#6A5BD6"/><circle r="6.5" fill="#4B3FAE"/></g>',
  straw:
    '<ellipse cx="100" cy="42" rx="62" ry="12" fill="#E3B85C"/><path d="M66 40 Q66 4 100 4 Q134 4 134 40 Q100 50 66 40Z" fill="#F0CD7C"/><path d="M66 32 Q100 43 134 32 L134 40 Q100 51 66 40Z" fill="#D9483B"/>',
  explorer:
    '<path d="M54 44 Q58 2 100 2 Q142 2 146 44Z" fill="#C9B187"/><path d="M40 50 Q100 26 160 50 Q152 56 144 53 Q100 38 56 53 Q48 56 40 50Z" fill="#A88F63"/><path d="M54 43 Q100 24 146 43 L145 36 Q100 18 55 36Z" fill="#7A6238"/><circle cx="100" cy="4" r="4" fill="#A88F63"/>',
  glasses:
    '<g fill="#FFFFFF" fill-opacity=".22" stroke="#2B3A55" stroke-width="4"><circle cx="78" cy="77" r="17"/><circle cx="122" cy="77" r="17"/><path d="M95 75 Q100 71 105 75" fill="none"/><path d="M61 74 L47 70 M139 74 L153 70" fill="none" stroke-linecap="round"/></g>',
  banana:
    '<g transform="translate(60 -20) scale(2.5) rotate(47 16 16)"><path d="M23.5 3.5c-.9.3-1.3 1-1.1 1.9.3 1.2.3 2.4.1 3.6-1.2 6.2-6.6 10.7-14.6 11.9-2 .3-3.6.7-3.9 2-.4 1.6 1.2 3 3.6 3.9 7.9 2.9 16.5-.3 20-7 2-3.9 1.9-8.2-.4-11.7-.6-.9-.8-1.7-.9-2.8-.1-1.3-1.4-2.3-2.8-1.8z" fill="#F2C14E"/><path d="M23.2 3.6l3.3-1 .7 3.6-4.7.8z" fill="#8A5A1C"/><circle cx="4.9" cy="23" r="1.5" fill="#8A5A1C"/></g>',
  shades:
    '<path d="M44 66 L156 66 L154 74 L143 74 Q143 94 122 94 Q105 94 103 76 L97 76 Q95 94 78 94 Q57 94 57 74 L46 74Z" fill="#1F2A3D"/><path d="M66 73 L76 73 L69 84Z M111 73 L121 73 L114 84Z" fill="#FFFFFF" fill-opacity=".35"/>',
  wreath:
    '<path d="M48 58 Q100 18 152 58" stroke="#3F9A63" stroke-width="7" fill="none" stroke-linecap="round"/><g><circle cx="54" cy="52" r="8" fill="#F2A0B5"/><circle cx="54" cy="52" r="3" fill="#FFFFFF"/><circle cx="76" cy="40" r="9" fill="#FFFFFF"/><circle cx="76" cy="40" r="3.5" fill="#F2C14E"/><circle cx="100" cy="36" r="10" fill="#E5677A"/><circle cx="100" cy="36" r="4" fill="#F2C14E"/><circle cx="124" cy="40" r="9" fill="#FFFFFF"/><circle cx="124" cy="40" r="3.5" fill="#F2C14E"/><circle cx="146" cy="52" r="8" fill="#F2A0B5"/><circle cx="146" cy="52" r="3" fill="#FFFFFF"/></g>',
  crown:
    '<path d="M64 42 L58 8 L80 24 L100 0 L120 24 L142 8 L136 42 Q100 30 64 42Z" fill="#F2C14E"/><path d="M64 42 Q100 30 136 42 L135 48 Q100 36 65 48Z" fill="#D49A2A"/><circle cx="100" cy="24" r="5" fill="#E5677A"/><circle cx="78" cy="30" r="3.5" fill="#4C9BE8"/><circle cx="122" cy="30" r="3.5" fill="#4C9BE8"/>',
} as const;

export type Outfit = keyof typeof OUTFITS;
export const OUTFIT_IDS = Object.keys(OUTFITS) as readonly Outfit[];

/** Level that brings an outfit; the first level starts without one. */
export function outfitLevel(outfit: Outfit): number {
  return OUTFIT_IDS.indexOf(outfit) + 2;
}

/** Newest outfit gained on the way from one level to a higher one. */
export function gainedOutfit(from: number, to: number): Outfit | undefined {
  return OUTFIT_IDS.filter((id) => outfitLevel(id) > from && outfitLevel(id) <= to).at(-1);
}

/** Worn around the neck, so it does not tilt with the head. */
const ON_BODY: ReadonlySet<Outfit> = new Set(['bow']);

/** Markup of an outfit in the place and tilt the artwork of the mood has its head. */
export function outfitArt(outfit: Outfit, mood: keyof typeof MONKEY_ART): string {
  const tilt = /rotate\((-?[\d.]+) 100 96\)/.exec(MONKEY_ART[mood])?.[1] ?? '0';
  const head = ON_BODY.has(outfit) ? '' : ` rotate(${tilt} 100 96)`;
  return `<g data-outfit="${outfit}" transform="translate(20 4)${head}">${OUTFITS[outfit]}</g>`;
}

export const OUTFIT_STORAGE_KEY = 'kartei.outfit';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The outfit chosen on this device; anything unusable means none. */
export function readOutfit(storage: StorageLike | undefined): Outfit | null {
  try {
    const value = storage?.getItem(OUTFIT_STORAGE_KEY);
    return OUTFIT_IDS.find((id) => id === value) ?? null;
  } catch {
    return null;
  }
}

/** Returns false if storage is unavailable (lasts for this session only). */
export function writeOutfit(storage: StorageLike | undefined, outfit: Outfit | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(OUTFIT_STORAGE_KEY, outfit ?? 'none');
    return true;
  } catch {
    return false;
  }
}
