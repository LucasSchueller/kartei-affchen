import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { BUILTIN_LINK_KINDS, type LinkKindDef } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';

const KEY_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** Settings section for the user's own link kinds (ADR 0019 sections 1 and 3). */
export function CustomLinkKinds() {
  const { t } = useTranslation();
  const store = useStore();
  const live = useLive(async (s) => (await s.settings.getUser()).linkKinds ?? [], []);
  const kinds: readonly LinkKindDef[] = live.status === 'ready' ? live.value : [];
  const [key, setKey] = useState('');
  const [label, setLabel] = useState('');
  const [inverse, setInverse] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const { error, run } = useAction('settings');

  const save = (next: LinkKindDef[]) => run(() => store.settings.updateUser({ linkKinds: next }));

  async function add(event: FormEvent) {
    event.preventDefault();
    const k = key.trim();
    const l = label.trim();
    if (!KEY_RE.test(k)) return setMessage(t('links.kinds.invalidKey'));
    if (kinds.some((x) => x.key === k) || BUILTIN_LINK_KINDS.some((x) => x.key === k)) {
      return setMessage(t('links.kinds.duplicateKey'));
    }
    if (l === '') return setMessage(t('links.kinds.labelRequired'));
    const inv = inverse.trim();
    setMessage(null);
    if (await save([...kinds, { key: k, label: l, ...(inv ? { inverseLabel: inv } : {}) }])) {
      setKey('');
      setLabel('');
      setInverse('');
    }
  }

  return (
    <section className="ka-glass flex flex-col gap-3 p-4" aria-labelledby="custom-kinds-title">
      <h3 id="custom-kinds-title" className="font-medium">
        {t('links.kinds.title')}
      </h3>
      <p className="text-sm text-muted">{t('links.kinds.hint')}</p>
      {kinds.length === 0 ? (
        live.status === 'ready' && <p className="text-secondary">{t('links.kinds.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="custom-kinds">
          {kinds.map((k) => (
            <li key={k.key} className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                {k.label}
                {k.inverseLabel ? ` / ${k.inverseLabel}` : ''}
                <span className="text-sm text-muted">{` (${k.key})`}</span>
              </span>
              <button
                type="button"
                aria-label={t('links.kinds.remove', { label: k.label })}
                onClick={() => void save(kinds.filter((x) => x.key !== k.key))}
                className="ka-btn ka-btn--glass ka-btn--icon"
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void add(e)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          {t('links.kinds.key')}
          <input value={key} onChange={(e) => setKey(e.target.value)} className="ka-input" />
        </label>
        <label className="flex flex-col gap-1">
          {t('links.kinds.label')}
          <input value={label} onChange={(e) => setLabel(e.target.value)} className="ka-input" />
        </label>
        <label className="flex flex-col gap-1">
          {t('links.kinds.inverse')}
          <input
            value={inverse}
            onChange={(e) => setInverse(e.target.value)}
            className="ka-input"
          />
        </label>
        <ActionErrorNotice error={error} lead={t('links.kinds.saveFailed')} />
        {message && (
          <p role="alert" className="text-danger">
            {message}
          </p>
        )}
        <div>
          {/* Saving writes the whole list, so it has to be loaded first. */}
          <button
            type="submit"
            disabled={live.status !== 'ready'}
            className="ka-btn ka-btn--secondary"
          >
            {t('links.kinds.add')}
          </button>
        </div>
      </form>
    </section>
  );
}
