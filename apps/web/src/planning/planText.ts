import type { TFunction } from 'i18next';
import type { ExamOutlook, PlanDay } from '@kartei/scheduler';

export const minutesOf = (day: PlanDay): number => day.reviewMinutes + day.newMinutes;

/** Whole minutes, at least 1 when there is something to do. */
export const roundedMinutes = (minutes: number): number =>
  minutes > 0 ? Math.max(1, Math.round(minutes)) : 0;

/** "12 wiederholen, 5 neu"; empty without cards. */
export function cardsText(t: TFunction, part: { reviews: number; newCards: number }): string {
  return [
    part.reviews > 0 ? t('plan.reviews', { count: part.reviews }) : '',
    part.newCards > 0 ? t('plan.newCards', { count: part.newCards }) : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** What an exam still misses, calm and without judgement. */
export function shortfallText(t: TFunction, o: ExamOutlook): string {
  return o.introduced < o.newTotal
    ? t('plan.exam.someNew', { introduced: o.introduced, total: o.newTotal })
    : t('plan.exam.openReviews', { count: o.openReviews });
}
