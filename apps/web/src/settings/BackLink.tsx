import type { LinkProps } from '@tanstack/react-router';
import { HeaderBack } from '../HeaderBack';
import { useTranslation } from 'react-i18next';

/** Way back to the settings, the same on every page below them; deeper pages name their parent. */
export function BackLink({
  to = '/einstellungen',
  label,
}: {
  to?: NonNullable<LinkProps['to']>;
  label?: string;
}) {
  const { t } = useTranslation();
  return <HeaderBack to={to} label={label ?? t('settings.back')} />;
}
