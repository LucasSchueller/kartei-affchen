import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { logger } from '../errors/logger';
import { dismissHint, readPlatform, shouldShowInstallHint } from './installHint';

function localStorageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Quiet, closable hint for iOS users in a normal browser tab: on the home screen the app keeps
 * its data (concept 7). Hidden once closed; the choice lives in localStorage on this device.
 */
export function InstallHint() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() =>
    shouldShowInstallHint(readPlatform(), localStorageOrUndefined()),
  );
  if (!visible) return null;
  return (
    <div role="note" className="ka-notice flex-row items-start gap-3" data-testid="install-hint">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <strong className="font-medium">{t('install.title')}</strong>
        <span className="text-secondary">{t('install.body')}</span>
      </div>
      <button
        type="button"
        className="ka-btn ka-btn--icon ka-btn--glass"
        aria-label={t('install.dismiss')}
        onClick={() => {
          setVisible(false);
          if (!dismissHint(localStorageOrUndefined())) {
            logger.warn('install hint dismissal not saved');
          }
        }}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
