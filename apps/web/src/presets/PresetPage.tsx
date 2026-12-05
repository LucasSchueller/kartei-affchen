import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DEFAULT_SETTINGS, type PartialPresetSettings, type PresetSettings } from '@kartei/core';
import { useStore } from '../store/StoreProvider';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { SettingField } from './SettingField';
import { FIELDS, GROUPS } from './settingsMeta';

/** All settings of one preset, grouped; valid values are saved immediately. */
export function PresetPage() {
  const { t } = useTranslation();
  const store = useStore();
  const { presetId } = useParams({ from: '/presets/$presetId' });
  const live = useLive((s) => s.presets.list(), []);
  const [name, setName] = useState('');
  const [error, setError] = useState(false);
  const preset = live.status === 'ready' ? live.value.find((p) => p.id === presetId) : undefined;
  const storedName = preset?.name;

  useEffect(() => {
    if (storedName !== undefined) setName(storedName);
  }, [storedName]);

  async function run(action: () => Promise<unknown>) {
    setError(false);
    try {
      await action();
    } catch (err) {
      logActionError('presets', err);
      setError(true);
    }
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '' || trimmed === storedName) return;
    void run(() => store.presets.update(presetId, { name: trimmed }));
  }

  function commit(key: string, value: unknown) {
    if (!preset) return;
    const settings: Record<string, unknown> = { ...preset.settings };
    if (value === undefined) delete settings[key];
    else settings[key] = value;
    void run(() => store.presets.update(presetId, { settings }));
  }

  return (
    <section className="flex flex-col gap-4">
      <Link to="/presets" className="ka-link">
        {t('presets.backToList')}
      </Link>
      {live.status === 'ready' && !preset && <p>{t('presets.notFound')}</p>}
      {preset && (
        <>
          <h2 className="text-2xl font-semibold">{preset.name}</h2>
          {error && (
            <p role="alert" className="ka-notice ka-notice--error text-danger">
              {t('presets.saveError')}
            </p>
          )}
          <form onSubmit={rename} className="flex items-end gap-2">
            <label className="flex flex-col gap-1">
              <span>{t('presets.name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={name.trim() === ''}
                className="ka-input"
              />
            </label>
            <button
              type="submit"
              disabled={name.trim() === ''}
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
          {GROUPS.map((group) => {
            const values: PresetSettings = {
              ...DEFAULT_SETTINGS,
              ...definedOnly(preset.settings),
            };
            const fields = FIELDS.filter(
              (f) => f.group === group && (!f.visible || f.visible(values)),
            );
            return (
              <fieldset key={group} className="flex flex-col">
                <legend className="text-lg font-semibold">{t(`presets.group.${group}`)}</legend>
                {fields.map((def) => (
                  <SettingField
                    key={def.key}
                    def={def}
                    value={(values as Record<string, unknown>)[def.key]}
                    onCommit={(v) => commit(def.key, v)}
                  />
                ))}
              </fieldset>
            );
          })}
        </>
      )}
    </section>
  );
}

/** Drops keys with `undefined` values so they do not hide the defaults when merged. */
function definedOnly(settings: PartialPresetSettings): Partial<PresetSettings> {
  return Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined));
}
