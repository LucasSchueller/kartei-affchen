import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Icon,
  applyThemePreference,
  readThemePreference,
  writeThemePreference,
  type ThemePreference,
} from '@kartei/ui';
import { Segments } from '../settings/Segments';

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

const ICONS = { system: 'sunMoon', light: 'sun', dark: 'moon' } as const;

/** Automatic, light or dark, all visible; the choice is stored on this device only. */
export function ThemeChoice() {
  const { t } = useTranslation();
  const [preference, setPreference] = useState<ThemePreference>(() =>
    readThemePreference(storage()),
  );
  return (
    <Segments
      label={t('theme.title')}
      value={preference}
      options={(['system', 'light', 'dark'] as const).map((value) => ({
        value,
        label: t(`theme.${value}`),
        visual: <Icon name={ICONS[value]} size={20} />,
      }))}
      onChange={(value) => {
        const next = value as ThemePreference;
        setPreference(next);
        applyThemePreference(document.documentElement, next);
        writeThemePreference(storage(), next);
      }}
    />
  );
}
