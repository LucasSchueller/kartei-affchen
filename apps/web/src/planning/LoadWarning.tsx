import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { needsWarning, useLoadForecast } from './load';

/** Calm hint when the coming load is larger than the day budget; silent otherwise. */
export function LoadWarning() {
  const { t } = useTranslation();
  const load = useLoadForecast();
  if (load.status !== 'ready' || !needsWarning(load.value)) return null;
  return (
    <div role="status" className="ka-notice flex flex-col gap-1" data-testid="load-warning">
      <p>{t('stats.load.warning')}</p>
      <Link to="/statistik" className="ka-link">
        {t('stats.load.details')}
      </Link>
    </div>
  );
}
