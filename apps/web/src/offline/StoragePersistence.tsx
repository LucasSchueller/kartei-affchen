import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshPersistStatus, requestPersistence, usePersistStatus } from './persist';

/** Settings row: whether the browser promises to keep the local data (`storage.persist()`). */
export function StoragePersistence() {
  const { t } = useTranslation();
  const status = usePersistStatus();
  useEffect(() => {
    void refreshPersistStatus();
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-medium">{t('settings.storage')}</h3>
        <span data-testid="persist-status" className="text-sm text-secondary">
          {t(`persist.${status}`)}
        </span>
      </div>
      <p className="text-sm text-muted">{t(`persist.${status}Hint`)}</p>
      {status === 'denied' && (
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--compact self-start"
          onClick={() => void requestPersistence()}
        >
          {t('persist.ask')}
        </button>
      )}
    </div>
  );
}
