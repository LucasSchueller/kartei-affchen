import { reading } from './tokens.js';

/** Device-local reading settings for card content (concept 4.10), stored like the theme. */
export type TextSize = keyof typeof reading.textSize;
export type LineSpacing = keyof typeof reading.lineSpacing;

export interface ReadingPreference {
  textSize: TextSize;
  lineSpacing: LineSpacing;
}

export const TEXT_SIZES = Object.keys(reading.textSize) as TextSize[];
export const LINE_SPACINGS = Object.keys(reading.lineSpacing) as LineSpacing[];

export const TEXT_SIZE_STORAGE_KEY = 'kartei.textSize';
export const LINE_SPACING_STORAGE_KEY = 'kartei.lineSpacing';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function read<T extends string>(
  storage: StorageLike | undefined,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  try {
    const value = storage?.getItem(key);
    return allowed.find((a) => a === value) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Anything unusable (missing, invalid, storage blocked) means `normal`. */
export function readReadingPreference(storage: StorageLike | undefined): ReadingPreference {
  return {
    textSize: read(storage, TEXT_SIZE_STORAGE_KEY, TEXT_SIZES, 'normal'),
    lineSpacing: read(storage, LINE_SPACING_STORAGE_KEY, LINE_SPACINGS, 'normal'),
  };
}

/** Returns false if storage is unavailable (the choice then lasts for this session only). */
export function writeReadingPreference(
  storage: StorageLike | undefined,
  value: ReadingPreference,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(TEXT_SIZE_STORAGE_KEY, value.textSize);
    storage.setItem(LINE_SPACING_STORAGE_KEY, value.lineSpacing);
    return true;
  } catch {
    return false;
  }
}

/** Sets the data attributes that switch the CSS variables; `normal` removes the attribute. */
export function applyReadingPreference(
  root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>,
  value: ReadingPreference,
): void {
  const set = (name: string, choice: string) => {
    if (choice === 'normal') root.removeAttribute(name);
    else root.setAttribute(name, choice);
  };
  set('data-text-size', value.textSize);
  set('data-line-spacing', value.lineSpacing);
}
