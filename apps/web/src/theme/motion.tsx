import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyMotionEnabled, readMotionEnabled, writeMotionEnabled } from '@kartei/ui';
import { SwitchRow } from '../settings/rows';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Applies the stored choice to the page. Call once before the first render. */
export function initMotion(): void {
  applyMotionEnabled(document.documentElement, readMotionEnabled(storage()));
}

/** Switches the animations; stored on this device only, like the theme. */
export function MotionToggle() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(() => readMotionEnabled(storage()));
  return (
    <SwitchRow
      icon="sparkles"
      title={t('settings.motion')}
      hint={t('settings.motionHint')}
      checked={enabled}
      onChange={(checked) => {
        setEnabled(checked);
        applyMotionEnabled(document.documentElement, checked);
        writeMotionEnabled(storage(), checked);
      }}
    />
  );
}
