import { HeaderBack } from '../HeaderBack';
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Glossary } from '@kartei/core';
import { EditSheet } from '../a11y/EditSheet';
import { ConfirmDialog } from '../browser/ConfirmDialog';
import { PageTitle, QuietAction } from '../PageTitle';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { usePageTitle } from '../pageTitle';

type Mode = { kind: 'idle' } | { kind: 'create' } | { kind: 'edit'; glossary: Glossary };

function GlossaryForm({
  initial,
  onDone,
  onDelete,
}: {
  initial: Glossary | undefined;
  onDone: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const sources = useLive((s) => s.sources.list(), []);
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [sourceId, setSourceId] = useState(initial?.defaultSourceId ?? '');
  const [invalid, setInvalid] = useState(false);
  const { error, runOnce, busy } = useAction('glossary');

  async function submit() {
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
    <EditSheet
      title={t(initial ? 'glossary.glossaryForm' : 'glossary.create')}
      busy={busy}
      onClose={onDone}
      onSubmit={() => void submit()}
      onDelete={onDelete}
      deleteLabel={t('glossary.more.deleteGlossary')}
    >
      <label className="ka-field">
        <span className="ka-field__name">{t('glossary.fields.name')}</span>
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
      <label className="ka-field">
        <span className="ka-field__name">{t('glossary.fields.description')}</span>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="ka-input"
        />
      </label>
      <label className="ka-field">
        <span className="ka-field__name">{t('glossary.fields.defaultSource')}</span>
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
    </EditSheet>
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
    setMode({ kind: 'idle' });
    await run(() => store.glossaries.softDelete(glossary.id));
  }

  return (
    <section className="flex flex-col gap-4">
      <HeaderBack to="/decks" label={t('common.back')} />
      <PageTitle title={t('glossary.title')} intro={t('glossary.intro')}>
        <QuietAction
          icon="plus"
          size={24}
          label={t('glossary.create')}
          onClick={() => setMode({ kind: 'create' })}
        />
      </PageTitle>
      <ActionErrorNotice error={error} lead={t('glossary.saveError')} />
      {mode.kind === 'create' && (
        <GlossaryForm key="create" initial={undefined} onDone={() => setMode({ kind: 'idle' })} />
      )}
      {mode.kind === 'edit' && (
        <GlossaryForm
          key={mode.glossary.id}
          initial={mode.glossary}
          onDelete={() => {
            setDeleting(mode.glossary);
          }}
          onDone={() => setMode({ kind: 'idle' })}
        />
      )}
      {glossaries.status === 'ready' && list.length === 0 && mode.kind === 'idle' && (
        <p>{t('glossary.empty')}</p>
      )}
      {list.length > 0 && (
        <ul className="ka-card ka-list" aria-label={t('glossary.listLabel')}>
          {list.map((g) => (
            <li key={g.id} className="ka-open-row ka-line px-4">
              <span className="flex min-w-0 flex-1 flex-col">
                <Link
                  to="/glossar/$glossaryId"
                  params={{ glossaryId: g.id }}
                  className="ka-open-row__link font-medium"
                >
                  {g.name}
                </Link>
                <span className="text-sm text-muted">
                  {t('glossary.entryCount', { count: countOf(g.id) })}
                  {g.description ? ` · ${g.description}` : ''}
                </span>
              </span>
              <QuietAction
                icon="edit"
                label={t('glossary.edit', { name: g.name })}
                onClick={() => setMode({ kind: 'edit', glossary: g })}
              />
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={t('glossary.deleteTitle', { name: deleting.name })}
          body={t('glossary.deleteBody', { count: countOf(deleting.id) })}
          confirm={t('glossary.deleteConfirm')}
          onCancel={() => setDeleting(null)}
          onConfirm={() => void confirmDelete(deleting)}
        />
      )}
    </section>
  );
}
