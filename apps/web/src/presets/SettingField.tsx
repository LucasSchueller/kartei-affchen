import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TimerField } from './TimerField';
import {
  TIERS,
  draftText,
  parseDraft,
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
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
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
          className={inputClass}
          {...aria}
        >
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {t(`presets.option.${def.key}.${o}`)}
            </option>
          ))}
        </select>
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
          className="h-5 w-5"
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
          <label className="flex flex-col gap-1">
            <span>{t('presets.filter.cardTypes')}</span>
            <input
              value={f.cardTypes}
              disabled={disabled}
              onChange={(e) => change({ ...f, cardTypes: e.target.value })}
              {...aria}
              className={inputClass}
            />
          </label>
          <div className="flex gap-4">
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
          </div>
        </div>
      );
      break;
    }
    default:
      control = (
        <input
          id={id}
          value={draftText(draft)}
          disabled={disabled}
          inputMode={def.kind === 'steps' ? 'text' : 'decimal'}
          onChange={(e) => change(e.target.value)}
          className={`${inputClass} w-48`}
          {...aria}
        />
      );
  }

  const grouped = def.kind === 'tiers' || def.kind === 'filter';
  return (
    <div className="flex flex-col gap-1 border-t border-line-subtle py-2">
      {grouped ? (
        <span id={`${id}-label`} className="font-medium">
          {label}
        </span>
      ) : (
        <label
          htmlFor={id}
          id={`${id}-label`}
          className={def.kind === 'bool' ? 'flex items-center gap-2 font-medium' : 'font-medium'}
        >
          {def.kind === 'bool' && control}
          {label}
        </label>
      )}
      {!grouped && def.kind !== 'bool' && control}
      {grouped && control}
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
