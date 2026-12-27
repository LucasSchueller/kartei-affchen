import { Link, type LinkProps } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

/** Way back to the settings, the same on every page below them; deeper pages name their parent. */
export function BackLink({
  to = '/einstellungen',
  label,
}: {
  to?: NonNullable<LinkProps['to']>;
  label?: string;
}) {
  const { t } = useTranslation();
  return (
    <Link
      to={to}
      className="ka-link inline-flex min-h-11 items-center gap-1 self-start no-underline"
    >
      <Icon name="left" size={16} />
      {label ?? t('settings.back')}
    </Link>
  );
}
