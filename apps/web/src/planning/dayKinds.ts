import { DEFAULT_DAY_KINDS, type DayKind, type UserSettings } from '@kartei/core';
import type { DayKindInput } from '@kartei/scheduler';
import type { TFunction } from 'i18next';

/** A day kind as the UI shows it: label resolved, `builtin` for the neutral defaults. */
export interface DayKindView {
  key: string;
  label: string;
  minutes: number | null;
  color?: string;
  builtin: boolean;
}

const BUILTIN_KEYS = new Set(DEFAULT_DAY_KINDS.map((k) => String(k.key)));

/**
 * The day kinds of the user, or the neutral defaults. A stored kind with an empty label that
 * matches a default key takes its label from i18n (`dayKind.<key>`), so defaults stay translated.
 */
export function dayKindViews(user: Pick<UserSettings, 'dayKinds'>, t: TFunction): DayKindView[] {
  const source: readonly DayKind[] =
    user.dayKinds ??
    DEFAULT_DAY_KINDS.map((k) => ({
      key: String(k.key),
      label: '',
      minutes: k.minutes as number | null,
    }));
  return source.map((k) => {
    const builtin = BUILTIN_KEYS.has(k.key);
    const label = k.label !== '' ? k.label : builtin ? t(`dayKind.${k.key}`) : k.key;
    return {
      key: k.key,
      label,
      minutes: k.minutes,
      ...(k.color ? { color: k.color } : {}),
      builtin,
    };
  });
}

/** Stored form of a kind list; labels of unchanged defaults stay empty (translated at display). */
export function toStoredKinds(views: readonly DayKindView[], t: TFunction): DayKind[] {
  return views.map((v) => ({
    key: v.key,
    label: v.builtin && v.label === t(`dayKind.${v.key}`) ? '' : v.label,
    minutes: v.minutes,
    ...(v.color ? { color: v.color } : {}),
  }));
}

export const toBudgetKinds = (views: readonly DayKindView[]): DayKindInput[] =>
  views.map((v) => ({ key: v.key, minutes: v.minutes }));

/** Parses a minutes field: empty = no limit (null), otherwise a whole number of 0 to 1440. */
export function parseMinutes(text: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (!/^\d{1,4}$/.test(trimmed)) return { ok: false };
  const n = Number(trimmed);
  return n <= 1440 ? { ok: true, value: n } : { ok: false };
}
