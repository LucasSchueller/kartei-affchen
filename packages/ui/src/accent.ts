import { accents, ACCENTS, colors, type Accent, type ThemeName } from './tokens.js';

export const ACCENT_STORAGE_KEY = 'kartei.accent';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the colour world chosen on this device; anything unusable means the blue default. */
export function readAccent(storage: StorageLike | undefined): Accent {
  try {
    const value = storage?.getItem(ACCENT_STORAGE_KEY);
    return ACCENTS.find((a) => a === value) ?? 'sky';
  } catch {
    return 'sky';
  }
}

/** Returns false if storage is unavailable (the choice then lasts for this session only). */
export function writeAccent(storage: StorageLike | undefined, accent: Accent): boolean {
  if (!storage) return false;
  try {
    storage.setItem(ACCENT_STORAGE_KEY, accent);
    return true;
  } catch {
    return false;
  }
}

/** Sets `data-accent` on the root element; the default needs none. */
export function applyAccent(
  root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>,
  accent: Accent,
): void {
  if (accent === 'sky') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', accent);
}

/** All colours of a theme in one colour world. */
export function accentColors(accent: Accent, theme: ThemeName): Record<string, string> {
  return { ...colors[theme], ...(accent === 'sky' ? {} : accents[accent][theme]) };
}
