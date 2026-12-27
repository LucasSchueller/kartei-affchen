import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { PresetSettings } from '@kartei/core';
import { Icon, Pill, type IconName } from '@kartei/ui';
import { IconTile } from '../settings/rows';
import {
  FIELDS,
  GROUPS,
  groupOf,
  type FieldDef,
  type FieldKey,
  type GroupKey,
} from './settingsMeta';

/** One line per group with its current values, so most questions are answered without opening it. */
function summaryOf(t: TFunction, group: GroupKey, s: Partial<PresetSettings>): string {
  const option = (key: FieldKey, value: unknown) => t(`presets.option.${key}.${String(value)}`);
  switch (group) {
    case 'pace':
      return t('presets.summary.pace', { new: s.newPerDay, review: s.reviewLimitPerDay });
    case 'cards':
      return [
        option('selection', s.selection),
        s.selection === 'due' && s.orderDue
          ? option('orderDue', `${s.orderDue.order}-${s.orderDue.subdeckMode}`)
          : option('order', s.order),
      ].join(' · ');
    case 'mistakes':
      return option('failedHandling', s.failedHandling);
    case 'session':
      return [
        option('ratingScheme', s.ratingScheme),
        s.timer
          ? t('presets.summary.timerOn', { work: s.timer.pomodoroWork })
          : t('presets.summary.timerOff'),
      ].join(' · ');
    case 'glossary':
      return option('autoLinkGlossary', s.autoLinkGlossary);
    case 'expert':
      return t('presets.summary.expert', {
        retention: Math.round((s.desiredRetention ?? 0) * 1000) / 10,
      });
  }
}

const GROUP_ICONS = {
  pace: 'target',
  cards: 'stacks',
  mistakes: 'repeat',
  session: 'timer',
  glossary: 'glossary',
  expert: 'wrench',
} as const satisfies Record<GroupKey, IconName>;

export interface SettingGroupsProps {
  /** Effective values; they decide which dependent fields show. */
  values: Partial<PresetSettings>;
  /** Whether a value was changed at this level (deck or preset). */
  changed: (key: FieldKey) => boolean;
  renderField: (def: FieldDef) => ReactNode;
}

/** All learning settings in collapsible groups, shared by the deck page and the preset page. */
export function SettingGroups({ values, changed, renderField }: SettingGroupsProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {GROUPS.map((group) => {
        const fields = FIELDS.filter(
          (f) => groupOf(f, values) === group && (!f.visible || f.visible(values)),
        );
        const count = fields.filter((f) => changed(f.key)).length;
        return (
          <details
            key={group}
            data-testid={`settings-${group}`}
            className="ka-card ka-disclosure"
            open={group === 'pace'}
          >
            <summary className="flex cursor-pointer items-center gap-3 p-4">
              <IconTile name={GROUP_ICONS[group]} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {t(`presets.group.${group}.title`)}
                  {count > 0 && <Pill>{t('presets.changedCount', { count })}</Pill>}
                </span>
                <span className="text-sm text-muted" data-testid={`summary-${group}`}>
                  {summaryOf(t, group, values)}
                </span>
              </span>
              <span className="ka-disclosure__chevron">
                <Icon name="down" />
              </span>
            </summary>
            <div className="ka-disclosure__body px-4 pb-2">
              <p className="pb-2 text-sm text-secondary">{t(`presets.group.${group}.hint`)}</p>
              {fields.map(renderField)}
            </div>
          </details>
        );
      })}
    </div>
  );
}
