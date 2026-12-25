export const MOTION_STORAGE_KEY = 'kartei.motion';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the "animations" setting; anything unusable (missing, invalid, blocked) means on. */
export function readMotionEnabled(storage: StorageLike | undefined): boolean {
  try {
    return storage?.getItem(MOTION_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Stores the setting locally. Returns false if storage is unavailable (lasts for this session only). */
export function writeMotionEnabled(storage: StorageLike | undefined, enabled: boolean): boolean {
  if (!storage) return false;
  try {
    storage.setItem(MOTION_STORAGE_KEY, enabled ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}

/**
 * Sets or removes `data-motion="off"` on the root element. The styles treat it like
 * `prefers-reduced-motion`; the system setting always wins, "on" never forces motion.
 */
export function applyMotionEnabled(
  root: Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>,
  enabled: boolean,
): void {
  if (enabled) root.removeAttribute('data-motion');
  else root.setAttribute('data-motion', 'off');
}
