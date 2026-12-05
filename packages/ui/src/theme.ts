import type { ThemeName } from './tokens.js';

/** User choice: follow the system or force a theme. */
export type ThemePreference = 'system' | ThemeName;

export const THEME_STORAGE_KEY = 'kartei.theme';

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Next value when the toggle is pressed: system, light, dark, system, ... */
export function nextThemePreference(current: ThemePreference): ThemePreference {
  return current === 'system' ? 'light' : current === 'light' ? 'dark' : 'system';
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the stored choice; anything unusable (missing, invalid, storage blocked) means `system`. */
export function readThemePreference(storage: StorageLike | undefined): ThemePreference {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return isThemePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Stores the choice locally. Returns false if storage is unavailable (the choice then lasts for this session only). */
export function writeThemePreference(
  storage: StorageLike | undefined,
  value: ThemePreference,
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(THEME_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

/** Sets or removes `data-theme` on the root element; `system` removes it so the media query decides. */
export function applyThemePreference(
  root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>,
  value: ThemePreference,
): void {
  if (value === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', value);
}
