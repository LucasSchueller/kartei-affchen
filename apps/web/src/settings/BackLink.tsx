import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

/** Way back to the settings, the same on every page below them. */
export function BackLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/einstellungen"
      className="ka-link inline-flex min-h-11 items-center gap-1 self-start no-underline"
    >
      <Icon name="left" size={16} />
      {t('settings.back')}
    </Link>
  );
}
