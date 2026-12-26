import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyMotionEnabled, readMotionEnabled, writeMotionEnabled } from '@kartei/ui';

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
    <label className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{t('settings.motion')}</span>
        <span className="text-sm text-muted">{t('settings.motionHint')}</span>
      </span>
      <input
        type="checkbox"
        checked={enabled}
        onChange={(e) => {
          setEnabled(e.target.checked);
          applyMotionEnabled(document.documentElement, e.target.checked);
          writeMotionEnabled(storage(), e.target.checked);
        }}
        className="size-5 flex-none accent-[var(--ka-primary)]"
      />
    </label>
  );
}
