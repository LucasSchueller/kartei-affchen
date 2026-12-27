import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsCard } from '../settings/rows';
import { refreshPersistStatus, requestPersistence, usePersistStatus } from './persist';

/** Settings row: whether the browser promises to keep the local data (`storage.persist()`). */
export function StoragePersistence() {
  const { t } = useTranslation();
  const status = usePersistStatus();
  useEffect(() => {
    void refreshPersistStatus();
  }, []);
  return (
    <SettingsCard icon="lock" title={t('settings.storage')} hint={t(`persist.${status}Hint`)}>
      <p data-testid="persist-status" className="text-sm font-medium text-secondary">
        {t(`persist.${status}`)}
      </p>
      {status === 'denied' && (
        <button
          type="button"
          className="ka-btn ka-btn--secondary self-start"
          onClick={() => void requestPersistence()}
        >
          {t('persist.ask')}
        </button>
      )}
    </SettingsCard>
  );
}
