import { applyReadingPreference, readReadingPreference, type ReadingPreference } from '@kartei/ui';

export function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export const loadReading = (): ReadingPreference => readReadingPreference(storage());

/** Applies the stored reading settings. Call once before the first render. */
export function initReading(): void {
  applyReadingPreference(document.documentElement, loadReading());
}
