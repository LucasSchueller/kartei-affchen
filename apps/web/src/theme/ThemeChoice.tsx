import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACCENTS,
  Icon,
  applyAccent,
  applyThemePreference,
  readAccent,
  readThemePreference,
  writeAccent,
  writeThemePreference,
  type Accent,
  type ThemePreference,
} from '@kartei/ui';
import { Segments } from '../settings/Segments';
import { applyThemeColor } from './themeColor';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// What applies right now, also when the storage is blocked.
let current: { theme: ThemePreference; accent: Accent } = { theme: 'system', accent: 'sky' };

function apply(change: Partial<typeof current>): void {
  current = { ...current, ...change };
  applyThemePreference(document.documentElement, current.theme);
  applyAccent(document.documentElement, current.accent);
  applyThemeColor(document, current.theme, current.accent);
}

/** Applies the stored choice to the page. Call once before the first render to avoid a flash. */
export function initTheme(): void {
  apply({ theme: readThemePreference(storage()), accent: readAccent(storage()) });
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
        apply({ theme: next });
        writeThemePreference(storage(), next);
      }}
    />
  );
}

/** Colour world of background and buttons, for light and dark; stored on this device only. */
export function AccentChoice() {
  const { t } = useTranslation();
  const [accent, setAccent] = useState<Accent>(() => readAccent(storage()));
  return (
    <Segments
      label={t('theme.accent.title')}
      value={accent}
      options={ACCENTS.map((value) => ({
        value,
        label: t(`theme.accent.${value}`),
        visual: <span aria-hidden="true" className="ka-accent-dot" data-accent={value} />,
      }))}
      onChange={(value) => {
        const next = value as Accent;
        setAccent(next);
        apply({ accent: next });
        writeAccent(storage(), next);
      }}
    />
  );
}
