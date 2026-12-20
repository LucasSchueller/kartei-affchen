import type { TFunction } from 'i18next';
import { BUILTIN_LINK_KINDS, type LinkKindDef } from '@kartei/core';

/** One selectable link kind of the editor. */
export interface KindOption {
  key: string;
  label: string;
}

/**
 * Display label of a link kind (ADR 0019 section 3). `inverse` reads the link from the target
 * side. Built-in kinds come from i18n, custom ones from the user settings, unknown keys (e.g.
 * from a package) are shown as the key itself.
 */
export function kindLabel(
  t: TFunction,
  kind: string,
  custom: readonly LinkKindDef[] | undefined,
  inverse: boolean,
): string {
  const builtin = BUILTIN_LINK_KINDS.find((k) => k.key === kind);
  if (builtin) return t(inverse ? builtin.inverseLabelKey : builtin.labelKey);
  const own = custom?.find((k) => k.key === kind);
  if (own) return inverse ? (own.inverseLabel ?? own.label) : own.label;
  return kind;
}

/** Built-in kinds first, then the user's own. */
export function kindOptions(
  t: TFunction,
  custom: readonly LinkKindDef[] | undefined,
): KindOption[] {
  return [
    ...BUILTIN_LINK_KINDS.map((k) => ({ key: k.key, label: t(k.labelKey) })),
    ...(custom ?? [])
      .filter((k) => !BUILTIN_LINK_KINDS.some((b) => b.key === k.key))
      .map((k) => ({ key: k.key, label: k.label })),
  ];
}
