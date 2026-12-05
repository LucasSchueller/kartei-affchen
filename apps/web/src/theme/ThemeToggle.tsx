import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  applyThemePreference,
  nextThemePreference,
  readThemePreference,
  writeThemePreference,
  type ThemePreference,
} from '@kartei/ui';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Applies the stored choice to the page. Call once before the first render to avoid a flash. */
export function initTheme(): void {
  applyThemePreference(document.documentElement, readThemePreference(storage()));
}

/** Cycles automatic, light and dark; the choice is stored on this device only. */
export function ThemeToggle() {
  const { t } = useTranslation();
  const [preference, setPreference] = useState<ThemePreference>(() =>
    readThemePreference(storage()),
  );
  const next = nextThemePreference(preference);
  return (
    <button
      type="button"
      className="ka-btn ka-btn--glass ka-btn--compact"
      aria-label={t('theme.switchTo', { mode: t(`theme.${next}`) })}
      onClick={() => {
        setPreference(next);
        applyThemePreference(document.documentElement, next);
        writeThemePreference(storage(), next);
      }}
    >
      {t(`theme.${preference}`)}
    </button>
  );
}
