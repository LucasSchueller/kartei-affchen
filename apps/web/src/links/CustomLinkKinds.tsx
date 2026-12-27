import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { LinkKindDef } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { newKindKey } from './newKindKey';

/** Settings section for the user's own link kinds (ADR 0019 sections 1 and 3). */
export function CustomLinkKinds() {
  const { t } = useTranslation();
  const store = useStore();
  const live = useLive(async (s) => (await s.settings.getUser()).linkKinds ?? [], []);
  const kinds: readonly LinkKindDef[] = live.status === 'ready' ? live.value : [];
  const [label, setLabel] = useState('');
  const [inverse, setInverse] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const { error, run } = useAction('settings');

  const save = (next: LinkKindDef[]) => run(() => store.settings.updateUser({ linkKinds: next }));

  async function add(event: FormEvent) {
    event.preventDefault();
    const l = label.trim();
    if (l === '') return setMessage(t('links.kinds.labelRequired'));
    if (kinds.some((x) => x.label.toLowerCase() === l.toLowerCase())) {
      return setMessage(t('links.kinds.duplicate'));
    }
    const inv = inverse.trim();
    setMessage(null);
    if (
      await save([
        ...kinds,
        { key: newKindKey(l, kinds), label: l, ...(inv ? { inverseLabel: inv } : {}) },
      ])
    ) {
      setLabel('');
      setInverse('');
    }
  }

  return (
    <section className="ka-card flex flex-col gap-4 p-4" aria-label={t('links.kinds.title')}>
      {kinds.length === 0 ? (
        live.status === 'ready' && <p className="text-secondary">{t('links.kinds.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="custom-kinds">
          {kinds.map((k) => (
            <li key={k.key} className="flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{k.label}</span>
                {k.inverseLabel && (
                  <span className="block text-sm text-muted">
                    {t('links.kinds.inverseShown', { label: k.inverseLabel })}
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label={t('links.kinds.remove', { label: k.label })}
                onClick={() => void save(kinds.filter((x) => x.key !== k.key))}
                className="ka-btn ka-btn--glass ka-btn--icon"
              >
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => void add(e)}
        className="flex flex-col gap-3 border-t border-line-subtle pt-4"
      >
        <label className="flex flex-col gap-1">
          {t('links.kinds.label')}
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('links.kinds.labelExample')}
            className="ka-input"
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('links.kinds.inverse')}
          <input
            value={inverse}
            onChange={(e) => setInverse(e.target.value)}
            placeholder={t('links.kinds.inverseExample')}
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
