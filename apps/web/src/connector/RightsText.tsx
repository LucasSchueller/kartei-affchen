import { useTranslation } from 'react-i18next';
import type { Right } from './api';

const KEY = { 'cards:read': 'read', 'cards:propose': 'propose' } as const;

export function rightKey(right: Right): (typeof KEY)[Right] {
  return KEY[right];
}

/** Rights of a connection in one line. */
export function RightsText({ scopes }: { scopes: readonly Right[] }) {
  const { t } = useTranslation();
  return <>{scopes.map((s) => t(`connector.rights.${rightKey(s)}.short`)).join(', ')}</>;
}
