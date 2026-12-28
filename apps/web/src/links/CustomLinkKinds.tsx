import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LinkKindDef } from '@kartei/core';
import { EditSheet } from '../a11y/EditSheet';
import { QuietAction } from '../PageTitle';
import { SettingsShell } from '../settings/SettingsShell';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { newKindKey } from './newKindKey';

/** Settings page for the user's own link kinds (ADR 0019 sections 1 and 3). */
export function CustomLinkKinds() {
  const { t } = useTranslation();
  const store = useStore();
  const live = useLive(async (s) => (await s.settings.getUser()).linkKinds ?? [], []);
  const kinds: readonly LinkKindDef[] = live.status === 'ready' ? live.value : [];
  const [label, setLabel] = useState('');
  const [inverse, setInverse] = useState('');
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const { error, run, clear } = useAction('settings');

  const save = (next: LinkKindDef[]) => run(() => store.settings.updateUser({ linkKinds: next }));

  function close() {
    clear();
    setAdding(false);
    setLabel('');
    setInverse('');
    setMessage(null);
  }

  async function add() {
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
      close();
    }
  }

  return (
    <SettingsShell
      title={t('links.kinds.title')}
      intro={t('links.kinds.hint')}
      actions={
        // Saving writes the whole list, so it has to be loaded first.
        <QuietAction
          icon="plus"
          size={24}
          label={t('links.kinds.new')}
          disabled={live.status !== 'ready'}
          onClick={() => setAdding(true)}
        />
      }
    >
      {!adding && <ActionErrorNotice error={error} lead={t('links.kinds.saveFailed')} />}
      {kinds.length === 0 ? (
        live.status === 'ready' && <p className="text-secondary">{t('links.kinds.empty')}</p>
      ) : (
        <ul className="ka-card ka-list" data-testid="custom-kinds">
          {kinds.map((k) => (
            <li key={k.key} className="ka-line px-4">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{k.label}</span>
                {k.inverseLabel && (
                  <span className="block text-sm text-muted">
                    {t('links.kinds.inverseShown', { label: k.inverseLabel })}
                  </span>
                )}
              </span>
              <QuietAction
                icon="trash"
                label={t('links.kinds.remove', { label: k.label })}
                onClick={() => void save(kinds.filter((x) => x.key !== k.key))}
              />
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <EditSheet title={t('links.kinds.new')} onClose={close} onSubmit={() => void add()}>
          <label className="ka-field">
            <span className="ka-field__name">{t('links.kinds.label')}</span>
            <input
              data-autofocus
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('links.kinds.labelExample')}
              className="ka-input"
            />
          </label>
          <label className="ka-field">
            <span className="ka-field__name">{t('links.kinds.inverse')}</span>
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
        </EditSheet>
      )}
    </SettingsShell>
  );
}
