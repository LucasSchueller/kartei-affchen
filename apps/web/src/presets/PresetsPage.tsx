import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Preset } from '@kartei/core';
import { useStore } from '../store/StoreProvider';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';

/** List of presets: create, soft-delete, choose the default preset. */
export function PresetsPage() {
  const { t } = useTranslation();
  const store = useStore();
  const presets = useLive((s) => s.presets.list(), []);
  const user = useLive((s) => s.settings.getUser(), []);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<Preset | null>(null);
  const [error, setError] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setError(false);
    try {
      await action();
    } catch (err) {
      logActionError('presets', err);
      setError(true);
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return;
    setName('');
    void run(() => store.presets.create({ name: trimmed, settings: {} }));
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
    <section className="flex flex-col gap-4">
      <Link to="/decks" className="text-amber-800 underline">
        {t('common.back')}
      </Link>
      <h2 className="text-2xl font-semibold">{t('presets.title')}</h2>
      <p className="text-stone-700">{t('presets.intro')}</p>
      {error && (
        <p role="alert" className="rounded bg-red-100 p-2 text-red-800">
          {t('presets.saveError')}
        </p>
      )}
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t('presets.defaultPreset')}</span>
        <select
          value={defaultId ?? ''}
          onChange={(e) =>
            void run(() => store.settings.updateUser({ defaultPresetId: e.target.value || null }))
          }
          className="w-64 rounded border border-stone-400 px-2 py-1"
        >
          <option value="">{t('presets.noDefaultPreset')}</option>
          {list.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <form onSubmit={create} className="flex items-end gap-2">
        <label className="flex flex-col gap-1">
          <span>{t('presets.newName')}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border border-stone-400 px-2 py-1"
          />
        </label>
        <button
          type="submit"
          disabled={name.trim() === ''}
          className="rounded bg-amber-700 px-3 py-1 text-white disabled:opacity-50"
        >
          {t('presets.create')}
        </button>
      </form>
      {presets.status === 'ready' && list.length === 0 && <p>{t('presets.empty')}</p>}
      {list.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('presets.listLabel')}>
          {list.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-2 rounded border border-stone-300 p-2"
            >
              <Link
                to="/presets/$presetId"
                params={{ presetId: p.id }}
                className="text-amber-800 underline"
              >
                {p.name}
              </Link>
              {p.id === defaultId && (
                <span className="rounded bg-amber-100 px-2 text-sm">{t('presets.isDefault')}</span>
              )}
              <button
                type="button"
                onClick={() => setDeleting(p)}
                className="rounded border border-stone-400 px-2 py-1 text-sm"
              >
                {t('presets.delete', { name: p.name })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="preset-delete-title"
          className="flex flex-col gap-3 rounded-lg border border-red-300 bg-white p-4 shadow"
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
              className="rounded border border-stone-400 px-3 py-1"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => confirmDelete(deleting)}
              className="rounded bg-red-700 px-3 py-1 text-white"
            >
              {t('presets.deleteConfirm')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
