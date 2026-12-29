import { colors, type ThemeName } from './tokens.js';

export type Rgb = readonly [number, number, number];

/** Share of the deck colour in the tinted surface per theme (design canvas, deck colour rule). */
const TINT_SHARE: Record<ThemeName, number> = { light: 0.16, dark: 0.24 };
const MIN_TEXT_CONTRAST = 4.5;
const MIN_EDGE_CONTRAST = 3;

export function parseHex(hex: string): Rgb {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  const digits = match?.[1];
  if (!digits) throw new Error(`invalid hex colour: ${hex}`);
  const full =
    digits.length === 3
      ? digits
          .split('')
          .map((c) => c + c)
          .join('')
      : digits;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(rgb: Rgb): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Linear mix: `share` of `b`, the rest of `a`. Channels are rounded. */
export function mix(a: Rgb, b: Rgb, share: number): Rgb {
  const channel = (i: 0 | 1 | 2): number => Math.round(a[i] * (1 - share) + b[i] * share);
  return [channel(0), channel(1), channel(2)];
}

/** WCAG 2.1 relative luminance. */
export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Text colour that is readable on any full colour: the usual dark text, else white or black. */
export function inkOn(hex: string): string {
  const ground = parseHex(hex);
  const candidates = [colors.light.text, '#FFFFFF', '#000000'];
  return candidates.find((c) => contrast(parseHex(c), ground) >= MIN_TEXT_CONTRAST) ?? '#000000';
}

export interface DeckColorStyle {
  /** The deck colour as chosen by the user; only for areas without text (dot, tile, bar). */
  readonly color: string;
  /** Tinted surface for text and icons. */
  readonly tint: string;
  /** Ink for text on `tint`, contrast at least 4.5:1. */
  readonly ink: string;
  /** Contrast of `ink` on `tint`. */
  readonly ratio: number;
  /** True if the full colour is below 3:1 to the surface: tiles then get a 1.5 px border in `ink`. */
  readonly needsBorder: boolean;
  /** Text colour for text directly on the full colour, or null if neither reaches 4.5:1 (use tint and ink). */
  readonly onFull: string | null;
}

/**
 * Derives readable colours from a user-chosen deck colour.
 * tint = mix(colour, surface, 16 % light / 24 % dark);
 * ink = mix(text, colour) with the largest colour share (5 % steps) that still reaches 4.5:1 on tint.
 */
export function deckColorStyle(hex: string, theme: ThemeName): DeckColorStyle {
  const c = parseHex(hex);
  const surface = parseHex(colors[theme]['surface.solid']);
  const text = parseHex(colors[theme].text);
  const tint = mix(surface, c, TINT_SHARE[theme]);
  let ink = text;
  for (let percent = 100; percent >= 0; percent -= 5) {
    const candidate = mix(text, c, percent / 100);
    if (contrast(candidate, tint) >= MIN_TEXT_CONTRAST) {
      ink = candidate;
      break;
    }
  }
  const white: Rgb = [255, 255, 255];
  const onWhite = contrast(white, c);
  const onText = contrast(text, c);
  return {
    color: toHex(c),
    tint: toHex(tint),
    ink: toHex(ink),
    ratio: Math.round(contrast(ink, tint) * 100) / 100,
    needsBorder: contrast(c, surface) < MIN_EDGE_CONTRAST,
    onFull:
      Math.max(onWhite, onText) >= MIN_TEXT_CONTRAST
        ? toHex(onWhite >= onText ? white : text)
        : null,
  };
}
