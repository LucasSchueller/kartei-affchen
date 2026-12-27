import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { KarteiStore } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { IconTile } from '../settings/rows';
import { parseMinutes, toStoredKinds, type DayKindView } from './dayKinds';

interface RowProps {
  kind: DayKindView;
  onChange: (next: DayKindView) => void;
  /** Only for the user's own kinds; the built-in ones stay. */
  onRemove?: () => void;
}

/** One kind: name and minutes are saved when the field is left. */
function KindRow({ kind, onChange, onRemove }: RowProps) {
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
    <li className="flex flex-wrap items-end gap-2 border-t border-line-subtle py-2">
      <label htmlFor={`${id}-label`} className="flex min-w-20 flex-1 basis-0 flex-col gap-1">
        <span className="text-sm text-muted">{t('planning.kinds.name')}</span>
        <input
          id={`${id}-label`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={commit}
          className="ka-input w-full"
        />
      </label>
      <label htmlFor={`${id}-minutes`} className="flex w-32 flex-col gap-1">
        <span className="text-sm text-muted">{t('planning.kinds.minutes')}</span>
        <input
          id={`${id}-minutes`}
          value={minutes}
          inputMode="numeric"
          placeholder={t('planning.kinds.noLimit')}
          aria-invalid={invalid}
          onChange={(e) => setMinutes(e.target.value)}
          onBlur={commit}
          className="ka-input w-full"
        />
      </label>
      {onRemove && (
        <button
          type="button"
          aria-label={t('planning.kinds.remove', { name: kind.label })}
          onClick={onRemove}
          className="ka-btn ka-btn--glass ka-btn--icon"
        >
          <Icon name="trash" size={20} />
        </button>
      )}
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
    <div className="flex flex-col gap-5">
      <section className="ka-card flex flex-col gap-3 p-4" aria-labelledby={`${id}-default`}>
        <div className="flex items-start gap-3">
          <IconTile name="target" />
          <div className="flex min-w-0 flex-1 flex-col">
            <h3 id={`${id}-default`} className="font-medium">
              {t('planning.default.title')}
            </h3>
            <p className="text-sm text-muted">{t('planning.default.hint')}</p>
          </div>
        </div>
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
      </section>
      <section className="ka-card flex flex-col gap-3 p-4" aria-labelledby={`${id}-kinds`}>
        <div className="flex items-start gap-3">
          <IconTile name="calendar" />
          <div className="flex min-w-0 flex-1 flex-col">
            <h3 id={`${id}-kinds`} className="font-medium">
              {t('planning.kinds.title')}
            </h3>
            <p className="text-sm text-muted">{t('planning.kinds.hint')}</p>
          </div>
        </div>
        <ul>
          {kinds.map((k) => (
            <KindRow
              key={k.key}
              kind={k}
              onChange={(next) => void save(kinds.map((x) => (x.key === next.key ? next : x)))}
              {...(k.builtin
                ? {}
                : { onRemove: () => void save(kinds.filter((x) => x.key !== k.key)) })}
            />
          ))}
        </ul>
        <form
          className="flex flex-wrap items-end gap-2 border-t border-line-subtle pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label
            htmlFor={`${id}-new-label`}
            className="flex min-w-20 flex-1 basis-0 flex-col gap-1"
          >
            <span className="text-sm text-muted">{t('planning.kinds.newName')}</span>
            <input
              id={`${id}-new-label`}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="ka-input w-full"
            />
          </label>
          <label htmlFor={`${id}-new-minutes`} className="flex w-32 flex-col gap-1">
            <span className="text-sm text-muted">{t('planning.kinds.newMinutes')}</span>
            <input
              id={`${id}-new-minutes`}
              value={newMinutes}
              inputMode="numeric"
              placeholder={t('planning.kinds.noLimit')}
              onChange={(e) => setNewMinutes(e.target.value)}
              className="ka-input w-full"
            />
          </label>
          <button type="submit" className="ka-btn ka-btn--secondary">
            {t('planning.kinds.add')}
          </button>
        </form>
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
