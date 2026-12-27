import { useMemo, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { GlossaryEntry } from '@kartei/core';
import { ConfirmDialog } from '../browser/ConfirmDialog';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { EntryForm } from './EntryForm';
import { EMPTY_ENTRY_FORM, entryMatches, entryPatch, formFromEntry } from './form';
import { learnEntriesAsCards, type LearnAsCardsResult } from './learnAsCards';
import { usePageTitle } from '../pageTitle';

type Mode = { kind: 'idle' } | { kind: 'create' } | { kind: 'edit'; entry: GlossaryEntry };

/** "Als Karten lernen": pick a deck, optionally add Latin to term cards, run (repeatable). */
function LearnPanel({
  entries,
  onClose,
}: {
  entries: readonly GlossaryEntry[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const decks = useLive((s) => s.decks.list(), []);
  const list = decks.status === 'ready' ? decks.value : [];
  const [deckId, setDeckId] = useState('');
  const [withLatin, setWithLatin] = useState(false);
  const [result, setResult] = useState<LearnAsCardsResult | null>(null);
  const { error, runOnce, busy } = useAction('glossary');
  const chosen = deckId || list[0]?.id || '';
  const hasLatin = entries.some((e) => e.latin?.trim());

  async function learn() {
    setResult(null);
    await runOnce(async () =>
      setResult(await learnEntriesAsCards(store, { entries, deckId: chosen, withLatin })),
    );
  }

  return (
    <section aria-label={t('glossary.learn.title')} className="ka-card flex flex-col gap-3 p-4">
      <h3 className="font-medium">{t('glossary.learn.title')}</h3>
      <p className="text-secondary">{t('glossary.learn.intro', { count: entries.length })}</p>
      {list.length === 0 ? (
        <p>{t('glossary.learn.noDeck')}</p>
      ) : (
        <label className="flex flex-col gap-1">
          {t('glossary.learn.deck')}
          <select value={chosen} onChange={(e) => setDeckId(e.target.value)} className="ka-input">
            {list.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {hasLatin && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={withLatin}
            onChange={(e) => setWithLatin(e.target.checked)}
          />
          {t('glossary.learn.withLatin')}
        </label>
      )}
      {result && (
        <p role="status" className="ka-notice">
          {t('glossary.learn.result', { created: result.created, existing: result.existing })}
          {result.incomplete > 0 &&
            ` ${t('glossary.learn.incomplete', { count: result.incomplete })}`}
        </p>
      )}
      <ActionErrorNotice error={error} lead={t('glossary.learn.error')} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || chosen === ''}
          onClick={() => void learn()}
          className="ka-btn ka-btn--primary"
        >
          {t('glossary.learn.run')}
        </button>
        <button type="button" onClick={onClose} className="ka-btn ka-btn--secondary">
          {t('glossary.learn.close')}
        </button>
      </div>
    </section>
  );
}

/** Entries of one glossary: search, create, edit, delete and turn into cards. */
export function GlossaryPage() {
  const { t } = useTranslation();
  const store = useStore();
  const { glossaryId } = useParams({ from: '/glossar/$glossaryId' });
  const glossary = useLive((s) => s.glossaries.get(glossaryId), [glossaryId], { critical: true });
  usePageTitle(glossary.status === 'ready' ? glossary.value?.name : undefined);
  const entries = useLive((s) => s.glossaryEntries.listByGlossary(glossaryId), [glossaryId], {
    critical: true,
  });
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [learning, setLearning] = useState(false);
  const [deleting, setDeleting] = useState<GlossaryEntry | null>(null);
  const { error, run } = useAction('glossary');

  const loaded = entries.status === 'ready' ? entries.value : undefined;
  const all = useMemo(() => loaded ?? [], [loaded]);
  const shown = useMemo(
    () =>
      all.filter((e) => entryMatches(e, query)).sort((a, b) => a.term.localeCompare(b.term, 'de')),
    [all, query],
  );
  const chosen = all.filter((e) => selected.has(e.id));

  if (glossary.status === 'ready' && !glossary.value) {
    return (
      <section className="flex flex-col gap-3">
        <Link to="/glossar" className="ka-link">
          {t('glossary.back')}
        </Link>
        <p>{t('glossary.notFound')}</p>
      </section>
    );
  }

  async function remove(entry: GlossaryEntry) {
    await run(() => store.glossaryEntries.softDelete(entry.id));
  }

  function toggle(id: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  return (
    <section className="flex flex-col gap-4">
      <Link to="/glossar" className="ka-link">
        {t('glossary.back')}
      </Link>
      <h2 className="text-2xl font-semibold">
        {glossary.status === 'ready' ? glossary.value?.name : ''}
      </h2>
      <ActionErrorNotice error={error} lead={t('glossary.saveError')} />
      {mode.kind === 'idle' && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode({ kind: 'create' })}
            className="ka-btn ka-btn--primary gap-2"
          >
            <Icon name="plus" size={18} />
            {t('glossary.entries.create')}
          </button>
          {all.length > 0 && (
            <button
              type="button"
              onClick={() => setLearning(true)}
              disabled={learning}
              className="ka-btn ka-btn--secondary gap-2"
            >
              <Icon name="stacks" size={18} />
              {t('glossary.learn.open')}
            </button>
          )}
        </div>
      )}
      {mode.kind === 'create' && (
        <EntryForm
          key="create"
          initial={EMPTY_ENTRY_FORM}
          onCancel={() => setMode({ kind: 'idle' })}
          onSubmit={async (value) => {
            await store.glossaryEntries.create({ ...value, glossaryId });
            setMode((m) => (m === mode ? { kind: 'idle' } : m));
          }}
        />
      )}
      {mode.kind === 'edit' && (
        <EntryForm
          key={mode.entry.id}
          initial={formFromEntry(mode.entry)}
          onCancel={() => setMode({ kind: 'idle' })}
          onSubmit={async (value) => {
            await store.glossaryEntries.update(mode.entry.id, entryPatch(value));
            setMode((m) => (m === mode ? { kind: 'idle' } : m));
          }}
        />
      )}
      {learning && (
        <LearnPanel entries={chosen.length > 0 ? chosen : all} onClose={() => setLearning(false)} />
      )}
      {all.length > 0 && (
        <label className="flex flex-col gap-1">
          {t('glossary.entries.search')}
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="ka-input"
          />
        </label>
      )}
      {entries.status === 'ready' && all.length === 0 && mode.kind === 'idle' && (
        <p>{t('glossary.entries.empty')}</p>
      )}
      {all.length > 0 && shown.length === 0 && <p>{t('glossary.entries.noMatch')}</p>}
      {shown.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('glossary.entries.listLabel')}>
          {shown.map((e) => (
            <li key={e.id} className="ka-card flex items-center gap-3 p-3">
              <input
                type="checkbox"
                checked={selected.has(e.id)}
                onChange={(ev) => toggle(e.id, ev.target.checked)}
                aria-label={t('glossary.entries.select', { term: e.term })}
                className="h-5 w-5"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">
                  {e.term}
                  {e.latin && (
                    <span className="font-normal text-secondary italic">{` · ${e.latin}`}</span>
                  )}
                </span>
                {e.short && <span className="text-sm text-muted">{e.short}</span>}
              </span>
              <button
                type="button"
                onClick={() => setMode({ kind: 'edit', entry: e })}
                aria-label={t('glossary.entries.edit', { term: e.term })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="edit" size={18} />
              </button>
              <button
                type="button"
                onClick={() => setDeleting(e)}
                aria-label={t('glossary.entries.delete', { term: e.term })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title={t('glossary.entries.deleteTitle', { term: deleting.term })}
          body={t('glossary.entries.deleteBody')}
          confirm={t('glossary.entries.deleteConfirm')}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null);
            void remove(deleting);
          }}
        />
      )}
    </section>
  );
}
