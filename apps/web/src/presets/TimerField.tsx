import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TIMER_LIMITS, parseDraft, toDraft, type TimerDraft } from './settingsMeta';
import type { SettingFieldProps } from './SettingField';

/** Pomodoro setting: a switch plus work and break minutes; valid values are saved right away. */
export function TimerField({
  def,
  value,
  disabled = false,
  onCommit,
  children,
}: SettingFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState<TimerDraft>(() => toDraft(def, value) as TimerDraft);
  const [error, setError] = useState<string | null>(null);
  const valueKey = JSON.stringify(value) ?? '';

  useEffect(() => {
    setDraft((current) => {
      const parsed = parseDraft(def, current);
      if (parsed.ok && JSON.stringify(parsed.value) === valueKey) return current;
      return toDraft(def, value) as TimerDraft;
    });
    setError(null);
    // `value` is represented by `valueKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey, def]);

  function change(next: TimerDraft) {
    setDraft(next);
    const parsed = parseDraft(def, next);
    if (parsed.ok) {
      setError(null);
      onCommit(parsed.value);
    } else {
      setError(parsed.error);
    }
  }

  return (
    <div className="flex flex-col gap-1 border-t border-line-subtle py-4 first:border-t-0">
      <label
        htmlFor={`${id}-on`}
        className="flex cursor-pointer items-center justify-between gap-4 font-medium"
      >
        {t('presets.field.timer.label')}
        <input
          id={`${id}-on`}
          type="checkbox"
          checked={draft.on}
          disabled={disabled}
          onChange={(e) => change({ ...draft, on: e.target.checked })}
          className="ka-switch"
        />
      </label>
      {draft.on && (
        <div className="flex flex-wrap gap-4">
          <label htmlFor={`${id}-work`} className="flex flex-col gap-1">
            <span className="text-sm">
              {t('presets.field.timer.work', {
                min: TIMER_LIMITS.work[0],
                max: TIMER_LIMITS.work[1],
              })}
            </span>
            <input
              id={`${id}-work`}
              value={draft.work}
              inputMode="numeric"
              disabled={disabled}
              onChange={(e) => change({ ...draft, work: e.target.value })}
              aria-invalid={error === 'presets.error.timerWork'}
              className="ka-input w-32"
            />
          </label>
          <label htmlFor={`${id}-rest`} className="flex flex-col gap-1">
            <span className="text-sm">
              {t('presets.field.timer.break', {
                min: TIMER_LIMITS.rest[0],
                max: TIMER_LIMITS.rest[1],
              })}
            </span>
            <input
              id={`${id}-rest`}
              value={draft.rest}
              inputMode="numeric"
              disabled={disabled}
              onChange={(e) => change({ ...draft, rest: e.target.value })}
              aria-invalid={error === 'presets.error.timerBreak'}
              className="ka-input w-32"
            />
          </label>
        </div>
      )}
      <p className="text-sm text-muted">{t('presets.field.timer.hint')}</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t(error, { min: 1 })}
        </p>
      )}
      {children}
    </div>
  );
}
