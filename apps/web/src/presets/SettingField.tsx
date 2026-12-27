import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { cardTypeRegistry } from '../card-types/registry';
import { IconTile } from '../settings/rows';
import { Segments } from '../settings/Segments';
import { useLive } from '../store/useLive';
import { TimerField } from './TimerField';
import {
  TIERS,
  draftText,
  parseDraft,
  stepped,
  toDraft,
  type Draft,
  type FieldDef,
  type FilterDraft,
} from './settingsMeta';

export interface SettingFieldProps {
  def: FieldDef;
  /** Current value; `undefined` for unset optional values. */
  value: unknown;
  disabled?: boolean;
  /** Empty optional values are invalid (an override needs a value). */
  required?: boolean;
  /** Called with a valid new value (`undefined` clears an optional value). */
  onCommit: (value: unknown) => void;
  /** Extra controls under the field (origin text, override switch). */
  children?: ReactNode;
}

/** Glossaries a preset links and resolves in; none ticked means all glossaries. */
function GlossaryChoice({
  selected,
  disabled,
  labelledBy,
  onChange,
}: {
  selected: readonly string[];
  disabled: boolean;
  labelledBy: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const glossaries = useLive((s) => s.glossaries.list(), []);
  const list = glossaries.status === 'ready' ? glossaries.value : [];
  if (glossaries.status === 'ready' && list.length === 0) {
    return <p className="text-secondary">{t('presets.glossaries.none')}</p>;
  }
  return (
    <div className="flex flex-col gap-1" role="group" aria-labelledby={labelledBy}>
      {list.map((g) => (
        <label key={g.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selected.includes(g.id)}
            disabled={disabled}
            onChange={(e) =>
              onChange(e.target.checked ? [...selected, g.id] : selected.filter((x) => x !== g.id))
            }
          />
          {g.name}
        </label>
      ))}
    </div>
  );
}

/** Card types to pick from; a stored type this app does not know stays in the list. */
function CardTypeChoice({
  selected,
  disabled,
  onChange,
}: {
  selected: readonly string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const { t } = useTranslation();
  const known = cardTypeRegistry.list().map((d) => ({ id: d.id, label: t(d.labelKey) }));
  const unknown = selected
    .filter((id) => !known.some((k) => k.id === id))
    .map((id) => ({ id, label: id }));
  return (
    <fieldset className="flex flex-col gap-1">
      <legend>{t('presets.filter.cardTypes')}</legend>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {[...known, ...unknown].map((type) => (
          <label key={type.id} className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              checked={selected.includes(type.id)}
              disabled={disabled}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...selected, type.id]
                    : selected.filter((id) => id !== type.id),
                )
              }
            />
            {type.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const inputClass = 'ka-input disabled:bg-primary-soft';

/** One setting: editable draft with validation; valid drafts are committed right away. */
export function SettingField(props: SettingFieldProps) {
  return props.def.kind === 'timer' ? <TimerField {...props} /> : <PlainSettingField {...props} />;
}

function PlainSettingField({
  def,
  value,
  disabled = false,
  required = false,
  onCommit,
  children,
}: SettingFieldProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => toDraft(def, value));
  const [error, setError] = useState<string | null>(null);
  const valueKey = JSON.stringify(value) ?? '';

  // Take over external changes (live query, override switched) unless the draft already means this value.
  useEffect(() => {
    setDraft((current) => {
      const parsed = parseDraft(def, current, !required);
      if (parsed.ok && JSON.stringify(parsed.value) === valueKey) return current;
      return toDraft(def, value);
    });
    setError(null);
    // `value` is represented by `valueKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey, def]);

  function change(next: Draft) {
    setDraft(next);
    const parsed = parseDraft(def, next, !required);
    if (parsed.ok) {
      setError(null);
      onCommit(parsed.value);
    } else {
      setError(parsed.error);
    }
  }

  const label = t(`presets.field.${def.key}.label`);
  const hintKey = `presets.field.${def.key}.hint`;
  const hint = i18n.exists(hintKey) ? t(hintKey) : null;
  // What the chosen option means, right where it is chosen.
  const optionKey = `presets.optionHint.${def.key}.${draftText(draft)}`;
  const isChoice = def.kind === 'enum' || def.kind === 'segments';
  const optionHint = isChoice && i18n.exists(optionKey) ? t(optionKey) : null;
  const optionId = `${id}-option`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [optionHint ? optionId : null, hint ? hintId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;
  const aria = {
    'aria-invalid': error !== null,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
  };

  let control: ReactNode;
  switch (def.kind) {
    case 'enum':
    case 'orderDue':
      control = (
        <select
          id={id}
          value={draftText(draft)}
          disabled={disabled}
          onChange={(e) => change(e.target.value)}
          className={`${inputClass} w-full`}
          {...aria}
        >
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o === def.recommended
                ? t('presets.recommended', { option: t(`presets.option.${def.key}.${o}`) })
                : t(`presets.option.${def.key}.${o}`)}
            </option>
          ))}
        </select>
      );
      break;
    case 'segments':
      control = (
        <Segments
          label={label}
          options={(def.options ?? []).map((o) => ({
            value: o,
            label: t(`presets.option.${def.key}.${o}`),
          }))}
          value={draftText(draft)}
          onChange={change}
          describedBy={describedBy}
        />
      );
      break;
    case 'bool':
      control = (
        <input
          id={id}
          type="checkbox"
          checked={draft === true}
          disabled={disabled}
          onChange={(e) => change(e.target.checked)}
          className="ka-switch"
          {...aria}
        />
      );
      break;
    case 'tiers':
      control = (
        <div className="flex gap-4" role="group" aria-labelledby={`${id}-label`}>
          {TIERS.map((tier) => {
            const list = draft as string[];
            return (
              <label key={tier} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={list.includes(tier)}
                  disabled={disabled}
                  onChange={(e) =>
                    change(e.target.checked ? [...list, tier] : list.filter((x) => x !== tier))
                  }
                />
                {t(`presets.tier.${tier}`)}
              </label>
            );
          })}
        </div>
      );
      break;
    case 'glossaries':
      control = (
        <GlossaryChoice
          selected={draft as string[]}
          disabled={disabled}
          labelledBy={`${id}-label`}
          onChange={change}
        />
      );
      break;
    case 'filter': {
      const f = draft as FilterDraft;
      control = (
        <div className="flex flex-col gap-2" role="group" aria-labelledby={`${id}-label`}>
          <label className="flex flex-col gap-1">
            <span>{t('presets.filter.tags')}</span>
            <input
              value={f.tags}
              disabled={disabled}
              onChange={(e) => change({ ...f, tags: e.target.value })}
              {...aria}
              className={inputClass}
            />
          </label>
          <CardTypeChoice
            selected={f.cardTypes}
            disabled={disabled}
            onChange={(cardTypes) => change({ ...f, cardTypes })}
          />
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
            <legend>{t('presets.filter.tiers')}</legend>
            {TIERS.map((tier) => (
              <label key={tier} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={f.tiers.includes(tier)}
                  disabled={disabled}
                  onChange={(e) =>
                    change({
                      ...f,
                      tiers: e.target.checked
                        ? [...f.tiers, tier]
                        : f.tiers.filter((x) => x !== tier),
                    })
                  }
                />
                {t(`presets.tier.${tier}`)}
              </label>
            ))}
          </fieldset>
        </div>
      );
      break;
    }
    case 'int':
    case 'optInt':
      control = (
        <div className="ka-stepper">
          <button
            type="button"
            aria-label={t('presets.stepper.less', { field: label })}
            disabled={disabled || draftText(draft).trim() === ''}
            onClick={() => change(stepped(def, draft, -1))}
            className="ka-btn ka-btn--secondary ka-btn--icon"
          >
            <Icon name="minus" size={20} />
          </button>
          <input
            id={id}
            value={draftText(draft)}
            disabled={disabled}
            inputMode="numeric"
            placeholder={def.kind === 'optInt' ? t('presets.unlimited') : undefined}
            onChange={(e) => change(e.target.value)}
            className={inputClass}
            {...aria}
          />
          <button
            type="button"
            aria-label={t('presets.stepper.more', { field: label })}
            disabled={disabled}
            onClick={() => change(stepped(def, draft, 1))}
            className="ka-btn ka-btn--secondary ka-btn--icon"
          >
            <Icon name="plus" size={20} />
          </button>
        </div>
      );
      break;
    default:
      control = (
        <input
          id={id}
          value={draftText(draft)}
          disabled={disabled}
          inputMode={def.kind === 'percent' ? 'decimal' : 'text'}
          onChange={(e) => change(e.target.value)}
          className={`${inputClass} w-full max-w-48`}
          {...aria}
        />
      );
  }

  const grouped =
    def.kind === 'segments' ||
    def.kind === 'tiers' ||
    def.kind === 'filter' ||
    def.kind === 'glossaries';
  return (
    <div className="flex flex-col gap-1 border-t border-line-subtle py-4 first:border-t-0">
      <div className={def.icon ? 'mb-1 flex items-center gap-3' : 'contents'}>
        {def.icon && <IconTile name={def.icon} />}
        {grouped ? (
          <span id={`${id}-label`} className="font-medium">
            {label}
          </span>
        ) : (
          <label
            htmlFor={id}
            id={`${id}-label`}
            className={
              def.kind === 'bool'
                ? 'flex cursor-pointer items-center justify-between gap-4 font-medium'
                : 'font-medium'
            }
          >
            {label}
            {def.kind === 'bool' && control}
          </label>
        )}
      </div>
      {!grouped && def.kind !== 'bool' && control}
      {grouped && control}
      {optionHint && (
        <p id={optionId} className="text-sm text-secondary">
          {optionHint}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {t(error)}
        </p>
      )}
      {children}
    </div>
  );
}
