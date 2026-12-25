import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { KarteiStore } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { parseMinutes, toStoredKinds, type DayKindView } from './dayKinds';

interface RowProps {
  kind: DayKindView;
  onChange: (next: DayKindView) => void;
}

/** One kind: name and minutes are saved when the field is left. */
function KindRow({ kind, onChange }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const [label, setLabel] = useState(kind.label);
  const [minutes, setMinutes] = useState(kind.minutes === null ? '' : String(kind.minutes));
  const [invalid, setInvalid] = useState(false);

  function commit() {
    const parsed = parseMinutes(minutes);
    if (!parsed.ok || label.trim() === '') {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (label.trim() !== kind.label || parsed.value !== kind.minutes) {
      onChange({ ...kind, label: label.trim(), minutes: parsed.value });
    }
  }

  return (
    <li className="flex flex-wrap items-end gap-3 border-t border-line-subtle py-2">
      <label htmlFor={`${id}-label`} className="flex min-w-40 flex-1 flex-col gap-1">
        <span className="text-sm text-muted">{t('planning.kinds.name')}</span>
        <input
          id={`${id}-label`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={commit}
          className="ka-input"
        />
      </label>
      <label htmlFor={`${id}-minutes`} className="flex w-40 flex-col gap-1">
        <span className="text-sm text-muted">{t('planning.kinds.minutes')}</span>
        <input
          id={`${id}-minutes`}
          value={minutes}
          inputMode="numeric"
          placeholder={t('planning.kinds.noLimit')}
          aria-invalid={invalid}
          onChange={(e) => setMinutes(e.target.value)}
          onBlur={commit}
          className="ka-input"
        />
      </label>
      {invalid && (
        <p role="alert" className="w-full text-sm text-muted">
          {t('planning.kinds.invalid')}
        </p>
      )}
    </li>
  );
}

export interface DayKindsEditorProps {
  store: KarteiStore;
  kinds: readonly DayKindView[];
  defaultMinutes: number | null;
}

/** Day kinds with their minutes, new kinds, and the default budget (ADR 0019 section 5). */
export function DayKindsEditor({ store, kinds, defaultMinutes }: DayKindsEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const [newLabel, setNewLabel] = useState('');
  const [newMinutes, setNewMinutes] = useState('');
  const [defaultText, setDefaultText] = useState(
    defaultMinutes === null ? '' : String(defaultMinutes),
  );
  const [invalid, setInvalid] = useState(false);
  const { error, run } = useAction('planning');

  function save(next: readonly DayKindView[]): Promise<boolean> {
    setInvalid(false);
    return run(() => store.settings.updateUser({ dayKinds: toStoredKinds(next, t) }));
  }

  async function add() {
    const parsed = parseMinutes(newMinutes);
    if (!parsed.ok || newLabel.trim() === '') {
      setInvalid(true);
      return;
    }
    const key = `custom-${crypto.randomUUID().slice(0, 8)}`;
    const added = { key, label: newLabel.trim(), minutes: parsed.value, builtin: false };
    if (!(await save([...kinds, added]))) return;
    setNewLabel('');
    setNewMinutes('');
  }

  async function commitDefault() {
    const parsed = parseMinutes(defaultText);
    if (!parsed.ok) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    await run(() => store.settings.updateUser({ defaultDailyMinutes: parsed.value }));
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="ka-glass flex flex-col gap-2 p-4" aria-labelledby={`${id}-kinds`}>
        <h3 id={`${id}-kinds`} className="text-lg font-semibold">
          {t('planning.kinds.title')}
        </h3>
        <p className="text-sm text-muted">{t('planning.kinds.hint')}</p>
        <ul>
          {kinds.map((k) => (
            <KindRow
              key={k.key}
              kind={k}
              onChange={(next) => void save(kinds.map((x) => (x.key === next.key ? next : x)))}
            />
          ))}
        </ul>
        <form
          className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label htmlFor={`${id}-new-label`} className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="text-sm text-muted">{t('planning.kinds.newName')}</span>
            <input
              id={`${id}-new-label`}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="ka-input"
            />
          </label>
          <label htmlFor={`${id}-new-minutes`} className="flex w-40 flex-col gap-1">
            <span className="text-sm text-muted">{t('planning.kinds.newMinutes')}</span>
            <input
              id={`${id}-new-minutes`}
              value={newMinutes}
              inputMode="numeric"
              placeholder={t('planning.kinds.noLimit')}
              onChange={(e) => setNewMinutes(e.target.value)}
              className="ka-input"
            />
          </label>
          <button type="submit" className="ka-btn ka-btn--secondary">
            {t('planning.kinds.add')}
          </button>
        </form>
      </section>
      <section className="ka-glass flex flex-col gap-2 p-4" aria-labelledby={`${id}-default`}>
        <h3 id={`${id}-default`} className="text-lg font-semibold">
          {t('planning.default.title')}
        </h3>
        <label htmlFor={`${id}-default-minutes`} className="flex flex-col gap-1">
          <span>{t('planning.default.label')}</span>
          <input
            id={`${id}-default-minutes`}
            value={defaultText}
            inputMode="numeric"
            placeholder={t('planning.kinds.noLimit')}
            onChange={(e) => setDefaultText(e.target.value)}
            onBlur={() => void commitDefault()}
            className="ka-input w-40"
          />
        </label>
        <p className="text-sm text-muted">{t('planning.default.hint')}</p>
      </section>
      <ActionErrorNotice error={error} lead={t('planning.error')} />
      {invalid && (
        <p role="alert" className="ka-notice">
          {t('planning.kinds.invalid')}
        </p>
      )}
    </div>
  );
}
