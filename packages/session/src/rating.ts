import type { Grade } from '@kartei/scheduler';

export type RatingScheme = 'binary' | 'four' | 'confidence5';

export interface RatingOption {
  value: number;
  grade: Grade;
  labelKey: string;
  key: string;
}

const opt = (scheme: string, value: number, name: string, grade: Grade): RatingOption => ({
  value,
  grade,
  labelKey: `study.rating.${scheme}.${name}`,
  key: String(value),
});

export const RATING_SCHEMES: Readonly<Record<RatingScheme, readonly RatingOption[]>> = {
  binary: [opt('binary', 1, 'no', 1), opt('binary', 2, 'yes', 3)],
  four: [
    opt('four', 1, 'again', 1),
    opt('four', 2, 'hard', 2),
    opt('four', 3, 'good', 3),
    opt('four', 4, 'easy', 4),
  ],
  confidence5: [
    opt('confidence5', 1, 'none', 1),
    opt('confidence5', 2, 'barely', 1),
    opt('confidence5', 3, 'half', 2),
    opt('confidence5', 4, 'good', 3),
    opt('confidence5', 5, 'perfect', 4),
  ],
};

/** Unknown scheme (newer client) falls back to `four`. */
export function ratingOptions(scheme: string): readonly RatingOption[] {
  return Object.hasOwn(RATING_SCHEMES, scheme)
    ? RATING_SCHEMES[scheme as RatingScheme]
    : RATING_SCHEMES.four;
}

export function toGrade(scheme: string, value: number): Grade {
  const found = ratingOptions(scheme).find((o) => o.value === value);
  if (!found) throw new RangeError(`Unknown rating value ${value} for scheme ${scheme}`);
  return found.grade;
}

export function isFailure(grade: Grade): boolean {
  return grade === 1;
}
