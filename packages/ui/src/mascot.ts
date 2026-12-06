export const MASCOT_STORAGE_KEY = 'kartei.mascot';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the "show the monkey" setting; anything unusable (missing, invalid, blocked) means on. */
export function readMascotEnabled(storage: StorageLike | undefined): boolean {
  try {
    return storage?.getItem(MASCOT_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Stores the setting locally. Returns false if storage is unavailable (lasts for this session only). */
export function writeMascotEnabled(storage: StorageLike | undefined, enabled: boolean): boolean {
  if (!storage) return false;
  try {
    storage.setItem(MASCOT_STORAGE_KEY, enabled ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}
