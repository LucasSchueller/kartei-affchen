import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { EditSheet } from '../a11y/EditSheet';
import { QuietAction } from '../PageTitle';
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
  const [creating, setCreating] = useState(false);
  const { error, run, runOnce, busy, clear } = useAction('presets');

  function closeForm() {
    clear();
    setCreating(false);
    setName('');
  }

  function create() {
    void runOnce(() => store.presets.create({ name: name.trim(), settings: {} })).then((done) => {
      if (done) closeForm();
    });
  }

  const list = presets.status === 'ready' ? presets.value : [];
  const defaultId = user.status === 'ready' ? user.value.defaultPresetId : null;

  return (
    <SettingsShell
      title={t('presets.title')}
      intro={t('presets.intro')}
      actions={
        <QuietAction
          icon="plus"
          size={24}
          label={t('presets.createTitle')}
          onClick={() => setCreating(true)}
        />
      }
    >
      {!creating && <ActionErrorNotice error={error} lead={t('presets.saveError')} />}
      {presets.status === 'ready' && list.length === 0 && (
        <p className="ka-notice">{t('presets.empty')}</p>
      )}
      {list.length > 0 && (
        <ul className="ka-card ka-list" aria-label={t('presets.listLabel')}>
          {list.map((p) => (
            <li key={p.id}>
              <Link to="/presets/$presetId" params={{ presetId: p.id }} className="ka-row min-w-0">
                <span className="min-w-0 flex-1 font-medium break-words">{p.name}</span>
                {p.id === defaultId && (
                  <span aria-hidden="true" className="ka-pill">
                    {t('presets.isDefault')}
                  </span>
                )}
                <Icon name="chevron" size={20} className="flex-none text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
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
      {creating && (
        <EditSheet
          title={t('presets.createTitle')}
          busy={busy}
          canSave={name.trim() !== ''}
          onClose={closeForm}
          onSubmit={create}
        >
          <label className="ka-field">
            <span className="ka-field__name">{t('presets.newName')}</span>
            <input
              data-autofocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('presets.nameExample')}
              className="ka-input"
            />
          </label>
          <p className="text-sm text-muted">{t('presets.createHint')}</p>
          <ActionErrorNotice error={error} lead={t('presets.saveError')} />
        </EditSheet>
      )}
    </SettingsShell>
  );
}
