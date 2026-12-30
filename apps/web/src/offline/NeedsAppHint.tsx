import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';

/** Device-local: the version whose hint the person closed. */
const KEY = 'kartei.needsApp.dismissed';

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Packaged app: the server has a version this APK is too old for (ADR 0043). */
export function NeedsAppHint({ version }: { version: string }) {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(read);
  if (dismissed === version) return null;
  return (
    <div role="status" className="flex items-center gap-3 ka-notice">
      <span className="min-w-0 flex-1">{t('update.needsApp', { version })}</span>
      <button
        type="button"
        className="ka-btn ka-btn--secondary"
        onClick={() => {
          setDismissed(version);
          try {
            localStorage.setItem(KEY, version);
          } catch (err) {
            // The hint then comes back at the next start.
            logger.warn('closing the hint was not saved', { err });
          }
        }}
      >
        {t('update.needsAppDismiss')}
      </button>
    </div>
  );
}
