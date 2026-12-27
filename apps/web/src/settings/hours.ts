import type { TFunction } from 'i18next';

export const HOURS: readonly number[] = Array.from({ length: 24 }, (_, hour) => hour);

export const formatHour = (t: TFunction, hour: number): string =>
  t('settings.studyDay.hour', { hour });
