import { HeaderBack } from '../HeaderBack';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DEFAULT_SETTINGS, type PartialPresetSettings, type PresetSettings } from '@kartei/core';
import { useStore } from '../store/StoreProvider';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useLive } from '../store/useLive';
import { SettingField } from './SettingField';
import { SettingGroups } from './SettingGroups';
import { Icon } from '@kartei/ui';
import { ConfirmDialog } from '../browser/ConfirmDialog';
import { PageTitle } from '../PageTitle';
import { usePageTitle } from '../pageTitle';

/** All settings of one preset, grouped; valid values are saved immediately. */
export function PresetPage() {
  const { t } = useTranslation();
  const store = useStore();
  const { presetId } = useParams({ from: '/presets/$presetId' });
  const live = useLive((s) => s.presets.list(), [], { critical: true });
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const { error, run } = useAction('presets');
  const preset = live.status === 'ready' ? live.value.find((p) => p.id === presetId) : undefined;
  const storedName = preset?.name;
  usePageTitle(storedName);

  useEffect(() => {
    if (storedName !== undefined) setName(storedName);
  }, [storedName]);

  function rename(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === storedName) return;
    void run(() => store.presets.update(presetId, { name: trimmed }));
  }

  async function remove() {
    setDeleting(false);
    const done = await run(async () => {
      const { defaultPresetId } = await store.settings.getUser();
      if (defaultPresetId === presetId) await store.settings.updateUser({ defaultPresetId: null });
      await store.presets.softDelete(presetId);
    });
    if (done) await navigate({ to: '/presets', replace: true });
  }

  function commit(key: string, value: unknown) {
    if (!preset) return;
    const settings: Record<string, unknown> = { ...preset.settings };
    if (value === undefined) delete settings[key];
    else settings[key] = value;
    void run(() => store.presets.update(presetId, { settings }));
  }

  const stored: Record<string, unknown> = preset ? definedOnly(preset.settings) : {};
  const values = { ...DEFAULT_SETTINGS, ...stored };

  return (
    <section className="flex flex-col gap-4">
      <HeaderBack to="/presets" label={t('presets.backToList')} />
      {live.status === 'ready' && !preset && <p>{t('presets.notFound')}</p>}
      {preset && (
        <>
          <PageTitle title={preset.name} />
          <ActionErrorNotice error={error} lead={t('presets.saveError')} />
          <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-40 flex-1 flex-col gap-1">
              <span>{t('presets.name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={name.trim() === ''}
                className="ka-input w-full"
              />
            </label>
            <button
              type="submit"
              disabled={name.trim() === '' || name.trim() === storedName}
              className="ka-btn ka-btn--secondary"
            >
              {t('presets.rename')}
            </button>
          </form>
          {name.trim() === '' && (
            <p role="alert" className="text-sm text-danger">
              {t('presets.error.nameRequired')}
            </p>
          )}
          <p className="text-secondary">{t('presets.unsetHint')}</p>
          <SettingGroups
            values={values}
            changed={(key) => stored[key] !== undefined}
            renderField={(def) => (
              <SettingField
                key={def.key}
                def={def}
                value={(values as Record<string, unknown>)[def.key]}
                onCommit={(v) => commit(def.key, v)}
              />
            )}
          />
          <button
            type="button"
            onClick={() => setDeleting(true)}
            className="ka-action ka-action--danger self-start"
          >
            <Icon name="trash" size={20} />
            {t('presets.deleteThis')}
          </button>
          {deleting && (
            <ConfirmDialog
              title={t('presets.deleteTitle', { name: preset.name })}
              body={t('presets.deleteBody')}
              confirm={t('presets.deleteConfirm')}
              onCancel={() => setDeleting(false)}
              onConfirm={() => void remove()}
            />
          )}
        </>
      )}
    </section>
  );
}

/** Drops keys with `undefined` values so they do not hide the defaults when merged. */
function definedOnly(settings: PartialPresetSettings): Partial<PresetSettings> {
  return Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined));
}
