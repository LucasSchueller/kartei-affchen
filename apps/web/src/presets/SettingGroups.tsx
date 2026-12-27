import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { PresetSettings } from '@kartei/core';
import { Pill, type IconName } from '@kartei/ui';
import { Disclosure } from '../settings/Disclosure';
import {
  FIELDS,
  MORE_GROUPS,
  draftText,
  groupOf,
  toDraft,
  type FieldDef,
  type FieldKey,
  type GroupKey,
} from './settingsMeta';

const ORDER_DUE = FIELDS.find((f) => f.key === 'orderDue')!;

type MoreGroup = (typeof MORE_GROUPS)[number];

/** One line per group with its current values, so most questions are answered without opening it. */
function summaryOf(t: TFunction, group: MoreGroup, s: Partial<PresetSettings>): string {
  const option = (key: FieldKey, value: unknown) => t(`presets.option.${key}.${String(value)}`);
  switch (group) {
    case 'order':
      return [
        s.selection === 'due' && s.orderDue
          ? option('orderDue', draftText(toDraft(ORDER_DUE, s.orderDue)))
          : option('order', s.order),
        t('presets.summary.reviews', { count: s.reviewLimitPerDay ?? 0 }),
      ].join(' · ');
    case 'mistakes':
      return s.maxRetryRounds === undefined
        ? t('presets.summary.retryUnlimited')
        : t('presets.summary.retry', { count: s.maxRetryRounds });
    case 'session':
      return s.timer
        ? t('presets.summary.timerOn', { work: s.timer.pomodoroWork })
        : t('presets.summary.timerOff');
    case 'glossary':
      return option('autoLinkGlossary', s.autoLinkGlossary);
    case 'expert':
      return t('presets.summary.expert', {
        retention: Math.round((s.desiredRetention ?? 0) * 1000) / 10,
      });
  }
}

const GROUP_ICONS = {
  order: 'listOrdered',
  mistakes: 'repeat',
  session: 'timer',
  glossary: 'glossary',
  expert: 'wrench',
} as const satisfies Record<MoreGroup, IconName>;

export interface SettingGroupsProps {
  /** Effective values; they decide which dependent fields show. */
  values: Partial<PresetSettings>;
  /** Whether a value was changed at this level (deck or preset). */
  changed: (key: FieldKey) => boolean;
  renderField: (def: FieldDef) => ReactNode;
  /** More collapsible rows at the start of the second part. */
  children?: ReactNode;
}

/**
 * All learning settings, shared by the deck page and the preset page: what people change regularly
 * is open at the top, everything else waits in one list of collapsed rows.
 */
export function SettingGroups({ values, changed, renderField, children }: SettingGroupsProps) {
  const { t } = useTranslation();
  const fieldsOf = (group: GroupKey) => {
    const fields = FIELDS.filter(
      (f) => groupOf(f, values) === group && (!f.visible || f.visible(values)),
    );
    // Fields that only ended up here for lack of use come last.
    const guest = (f: FieldDef) => Number(group === 'expert' && f.group !== group);
    return fields.sort((a, b) => guest(a) - guest(b));
  };
  return (
    <>
      <div data-testid="settings-main" className="ka-card px-4 py-1">
        {fieldsOf('main').map(renderField)}
      </div>
      <section className="flex flex-col gap-2">
        <h4 className="px-1 font-semibold text-secondary">{t('presets.more')}</h4>
        <div className="ka-card ka-list">
          {children}
          {MORE_GROUPS.map((group) => {
            const fields = fieldsOf(group);
            if (fields.length === 0) return null;
            const count = fields.filter((f) => changed(f.key)).length;
            return (
              <Disclosure
                key={group}
                testId={group}
                icon={GROUP_ICONS[group]}
                title={t(`presets.group.${group}`)}
                summary={summaryOf(t, group, values)}
                badge={count > 0 && <Pill>{t('presets.changedCount', { count })}</Pill>}
              >
                {fields.map(renderField)}
              </Disclosure>
            );
          })}
        </div>
      </section>
    </>
  );
}
