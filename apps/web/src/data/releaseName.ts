import type { TFunction } from 'i18next';
import type { Release } from '@kartei/format';

/** "0.3.0 vom 27.12.2026", or only one of both; undefined if the file says neither. */
export function releaseName(t: TFunction, r: Release): string | undefined {
  const date =
    r.createdAt === undefined
      ? undefined
      : new Date(r.createdAt).toLocaleDateString('de-DE', { dateStyle: 'medium' });
  if (r.version === undefined) return date && t('import.update.ofDate', { date });
  return date ? t('import.update.versionOfDate', { version: r.version, date }) : r.version;
}
