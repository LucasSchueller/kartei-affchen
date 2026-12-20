import type { DayKind } from './schema/entities.js';

/** A default day kind; the label is an i18n key, never text (ADR 0019 section 1). */
export interface DefaultDayKind extends Omit<DayKind, 'label'> {
  labelKey: string;
}

/** Day kinds used when `UserSettings.dayKinds` is missing; minutes null = no limit. */
export const DEFAULT_DAY_KINDS: readonly DefaultDayKind[] = [
  { key: 'normal', labelKey: 'dayKind.normal', minutes: null },
  { key: 'short', labelKey: 'dayKind.short', minutes: 15 },
  { key: 'free', labelKey: 'dayKind.free', minutes: null },
  { key: 'none', labelKey: 'dayKind.none', minutes: 0 },
];

/** A built-in link kind with the i18n keys of both directions (ADR 0019 section 3). */
export interface BuiltinLinkKind {
  key: string;
  labelKey: string;
  inverseLabelKey: string;
  /** Kind that reads the same link from the other side (display only, nothing is stored). */
  inverseKey: string;
}

export const BUILTIN_LINK_KINDS: readonly BuiltinLinkKind[] = [
  {
    key: 'relevantFor',
    labelKey: 'linkKind.relevantFor',
    inverseLabelKey: 'linkKind.relevantFor.inverse',
    inverseKey: 'relevantFor',
  },
  {
    key: 'seeAlso',
    labelKey: 'linkKind.seeAlso',
    inverseLabelKey: 'linkKind.seeAlso.inverse',
    inverseKey: 'seeAlso',
  },
  {
    key: 'causeOf',
    labelKey: 'linkKind.causeOf',
    inverseLabelKey: 'linkKind.causeOf.inverse',
    inverseKey: 'consequenceOf',
  },
  {
    key: 'consequenceOf',
    labelKey: 'linkKind.consequenceOf',
    inverseLabelKey: 'linkKind.consequenceOf.inverse',
    inverseKey: 'causeOf',
  },
  {
    key: 'oppositeOf',
    labelKey: 'linkKind.oppositeOf',
    inverseLabelKey: 'linkKind.oppositeOf.inverse',
    inverseKey: 'oppositeOf',
  },
  {
    key: 'confusableWith',
    labelKey: 'linkKind.confusableWith',
    inverseLabelKey: 'linkKind.confusableWith.inverse',
    inverseKey: 'confusableWith',
  },
];
