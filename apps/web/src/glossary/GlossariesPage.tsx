import { HeaderBack } from '../HeaderBack';
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Dialog, Icon } from '@kartei/ui';
import type { Glossary } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { usePageTitle } from '../pageTitle';

type Mode = { kind: 'idle' } | { kind: 'create' } | { kind: 'edit'; glossary: Glossary };

function GlossaryForm({ initial, onDone }: { initial: Glossary | undefined; onDone: () => void }) {
  const { t } = useTranslation();
  const store = useStore();
  const sources = useLive((s) => s.sources.list(), []);
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [sourceId, setSourceId] = useState(initial?.defaultSourceId ?? '');
  const [invalid, setInvalid] = useState(false);
  const { error, runOnce, busy } = useAction('glossary');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === '') {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    const desc = description.trim();
    const done = await runOnce(async () => {
      if (initial) {
        await store.glossaries.update(initial.id, {
          name: name.trim(),
          description: desc === '' ? undefined : desc,
          defaultSourceId: sourceId === '' ? undefined : sourceId,
        });
      } else {
        await store.glossaries.create({
          name: name.trim(),
          ...(desc !== '' ? { description: desc } : {}),
          ...(sourceId !== '' ? { defaultSourceId: sourceId } : {}),
        });
      }
    });
    if (done) onDone();
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label={t('glossary.glossaryForm')}
      className="ka-card flex flex-col gap-3 p-4"
    >
      <label className="flex flex-col gap-1">
        {t('glossary.fields.name')}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="ka-input"
          aria-invalid={invalid || undefined}
        />
      </label>
      {invalid && (
        <p role="alert" className="text-sm text-danger">
          {t('glossary.errors.nameRequired')}
        </p>
      )}
      <label className="flex flex-col gap-1">
        {t('glossary.fields.description')}
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="ka-input"
        />
      </label>
      <label className="flex flex-col gap-1">
        {t('glossary.fields.defaultSource')}
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="ka-input">
          <option value="">{t('glossary.fields.noSource')}</option>
          {(sources.status === 'ready' ? sources.value : []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.short}
            </option>
          ))}
        </select>
      </label>
      <ActionErrorNotice error={error} lead={t('glossary.saveError')} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={busy} className="ka-btn ka-btn--primary">
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Glossaries: create, rename and delete; each opens its entries. */
export function GlossariesPage() {
  const { t } = useTranslation();
  usePageTitle(t('glossary.title'));
  const store = useStore();
  const glossaries = useLive((s) => s.glossaries.list(), [], { critical: true });
  const entries = useLive((s) => s.glossaryEntries.list(), []);
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [deleting, setDeleting] = useState<Glossary | null>(null);
  const { error, run } = useAction('glossary');

  const list = glossaries.status === 'ready' ? glossaries.value : [];
  const countOf = (id: string) =>
    entries.status === 'ready' ? entries.value.filter((e) => e.glossaryId === id).length : 0;

  async function confirmDelete(glossary: Glossary) {
    setDeleting(null);
    await run(() => store.glossaries.softDelete(glossary.id));
  }

  return (
    <section className="flex flex-col gap-4">
      <HeaderBack to="/decks" label={t('common.back')} />
      <h2 className="text-2xl font-semibold">{t('glossary.title')}</h2>
      <p className="text-secondary">{t('glossary.intro')}</p>
      <ActionErrorNotice error={error} lead={t('glossary.saveError')} />
      {mode.kind === 'idle' && (
        <div>
          <button
            type="button"
            onClick={() => setMode({ kind: 'create' })}
            className="ka-btn ka-btn--primary gap-2"
          >
            <Icon name="plus" size={18} />
            {t('glossary.create')}
          </button>
        </div>
      )}
      {mode.kind === 'create' && (
        <GlossaryForm key="create" initial={undefined} onDone={() => setMode({ kind: 'idle' })} />
      )}
      {mode.kind === 'edit' && (
        <GlossaryForm
          key={mode.glossary.id}
          initial={mode.glossary}
          onDone={() => setMode({ kind: 'idle' })}
        />
      )}
      {glossaries.status === 'ready' && list.length === 0 && mode.kind === 'idle' && (
        <p>{t('glossary.empty')}</p>
      )}
      {list.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('glossary.listLabel')}>
          {list.map((g) => (
            <li key={g.id} className="ka-card flex items-center gap-3 p-3">
              <Link
                to="/glossar/$glossaryId"
                params={{ glossaryId: g.id }}
                className="flex min-w-0 flex-1 flex-col no-underline"
              >
                <span className="font-medium">{g.name}</span>
                <span className="text-sm text-muted">
                  {t('glossary.entryCount', { count: countOf(g.id) })}
                  {g.description ? ` · ${g.description}` : ''}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMode({ kind: 'edit', glossary: g })}
                aria-label={t('glossary.edit', { name: g.name })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="edit" size={18} />
              </button>
              <button
                type="button"
                onClick={() => setDeleting(g)}
                aria-label={t('glossary.delete', { name: g.name })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <Dialog role="alertdialog" labelledBy="glossary-delete-title" className="max-w-none">
          <h3 id="glossary-delete-title" className="text-lg font-semibold">
            {t('glossary.deleteTitle', { name: deleting.name })}
          </h3>
          <p>{t('glossary.deleteBody', { count: countOf(deleting.id) })}</p>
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
              onClick={() => void confirmDelete(deleting)}
              className="ka-btn ka-btn--danger"
            >
              {t('glossary.deleteConfirm')}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
