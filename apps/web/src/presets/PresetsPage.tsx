import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Preset } from '@kartei/core';
import { ModalScrim } from '../a11y/ModalScrim';
import { SettingsCard } from '../settings/rows';
import { SettingsShell } from '../settings/SettingsShell';
import { useStore } from '../store/StoreProvider';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useLive } from '../store/useLive';

/** List of presets: create, soft-delete, choose the default preset. */
export function PresetsPage() {
  const { t } = useTranslation();
  const store = useStore();
  const presets = useLive((s) => s.presets.list(), [], { critical: true });
  const user = useLive((s) => s.settings.getUser(), []);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<Preset | null>(null);
  const { error, run, runOnce, busy } = useAction('presets');

  function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return;
    void runOnce(() => store.presets.create({ name: trimmed, settings: {} })).then((done) => {
      if (done) setName('');
    });
  }

  const list = presets.status === 'ready' ? presets.value : [];
  const defaultId = user.status === 'ready' ? user.value.defaultPresetId : null;

  function confirmDelete(preset: Preset) {
    setDeleting(null);
    void run(async () => {
      if (defaultId === preset.id) await store.settings.updateUser({ defaultPresetId: null });
      await store.presets.softDelete(preset.id);
    });
  }

  return (
    <SettingsShell title={t('presets.title')} intro={t('presets.intro')}>
      <ActionErrorNotice error={error} lead={t('presets.saveError')} />
      {presets.status === 'ready' && list.length === 0 && (
        <p className="ka-notice">{t('presets.empty')}</p>
      )}
      {list.length > 0 && (
        <ul className="ka-card ka-list" aria-label={t('presets.listLabel')}>
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-1 pr-2">
              <Link to="/presets/$presetId" params={{ presetId: p.id }} className="ka-row min-w-0">
                <span className="min-w-0 flex-1 font-medium break-words">{p.name}</span>
                {p.id === defaultId && (
                  <span aria-hidden="true" className="ka-pill">
                    {t('presets.isDefault')}
                  </span>
                )}
                <Icon name="chevron" size={20} className="flex-none text-muted" />
              </Link>
              <button
                type="button"
                aria-label={t('presets.delete', { name: p.name })}
                onClick={() => setDeleting(p)}
                className="ka-btn ka-btn--glass ka-btn--icon flex-none"
              >
                <Icon name="trash" size={20} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <SettingsCard icon="plus" title={t('presets.createTitle')} hint={t('presets.createHint')}>
        <form onSubmit={create} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[min(14rem,100%)] flex-1 flex-col gap-1">
            <span className="text-sm">{t('presets.newName')}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('presets.nameExample')}
              className="ka-input w-full"
            />
          </label>
          <button
            type="submit"
            disabled={busy || name.trim() === ''}
            className="ka-btn ka-btn--primary"
          >
            {t('presets.create')}
          </button>
        </form>
      </SettingsCard>
      {list.length > 0 && (
        <SettingsCard
          icon="check"
          title={t('presets.defaultPreset')}
          hint={t('presets.defaultPresetHint')}
        >
          <select
            aria-label={t('presets.defaultPreset')}
            value={defaultId ?? ''}
            onChange={(e) =>
              void run(() => store.settings.updateUser({ defaultPresetId: e.target.value || null }))
            }
            className="ka-input w-full"
          >
            <option value="">{t('presets.noDefaultPreset')}</option>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </SettingsCard>
      )}
      {deleting && (
        <ModalScrim onClose={() => setDeleting(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="preset-delete-title"
            className="ka-dialog"
          >
            <h3 id="preset-delete-title" className="text-lg font-semibold">
              {t('presets.deleteTitle', { name: deleting.name })}
            </h3>
            <p>{t('presets.deleteBody')}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setDeleting(null)}
                className="ka-btn ka-btn--secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => confirmDelete(deleting)}
                className="ka-btn ka-btn--danger"
              >
                {t('presets.deleteConfirm')}
              </button>
            </div>
          </div>
        </ModalScrim>
      )}
    </SettingsShell>
  );
}
