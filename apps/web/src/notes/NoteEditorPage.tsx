import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { canEdit, generateCardsChecked, parseFields, type FieldIssue } from '@kartei/card-types';
import { Dialog, Icon } from '@kartei/ui';
import {
  toKarteiError,
  type KarteiError,
  type Note,
  type SourceRef,
  type Tier,
} from '@kartei/core';
import { SourceRefsEditor } from '../sources/SourceRefsEditor';
import { typeIcon } from '../card-types/typeIcon';
import { cardTypeRegistry, viewFor } from '../card-types/registry';
import { useStore } from '../store/StoreProvider';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { droppedCardsWithLogs } from './reconcile';
import { LinksEditor } from '../links/LinksEditor';
import { applyLinkChanges, loadDrafts, type LinkDraft } from '../links/draft';
import { usePageTitle } from '../pageTitle';

const NO_ISSUES: readonly FieldIssue[] = [];

function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

interface FormProps {
  deckId: string;
  /** Existing note (edit) or undefined (create). */
  note: Note | undefined;
  /** Card type of the note; for new notes the chosen one. */
  typeId: string;
}

function NoteForm({ deckId, note, typeId }: FormProps) {
  const { t } = useTranslation();
  const store = useStore();
  const navigate = useNavigate();
  const def = cardTypeRegistry.get(typeId);
  const view = viewFor(typeId);
  // Stored fields that do not parse are never replaced by empty ones: saving is blocked instead.
  const [initial] = useState<{ fields: unknown; failed: boolean }>(() => {
    if (!def) return { fields: undefined, failed: false };
    if (!note) return { fields: def.emptyFields(), failed: false };
    try {
      return { fields: parseFields(def, note.fields, note.typeVersion), failed: false };
    } catch (err) {
      logActionError('notes', err);
      return { fields: undefined, failed: true };
    }
  });
  const [fields, setFields] = useState<unknown>(initial.fields);
  const [tags, setTags] = useState(note?.tags.join(', ') ?? '');
  const [tier, setTier] = useState<Tier>(note?.tier ?? 'kern');
  const [extra, setExtra] = useState(note?.extra ?? '');
  const [annotation, setAnnotation] = useState(note?.annotation ?? '');
  const [refs, setRefs] = useState<SourceRef[]>(() => [...(note?.sources ?? [])]);
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const [storedLinkIds, setStoredLinkIds] = useState<string[]>([]);
  const [linksReady, setLinksReady] = useState(!note);
  const [linksFailed, setLinksFailed] = useState(false);
  const [linkError, setLinkError] = useState<KarteiError | null>(null);
  const [error, setError] = useState<KarteiError | null>(null);
  // Issues appear after the first save attempt and then follow every edit.
  const [attempted, setAttempted] = useState(false);
  const [dropping, setDropping] = useState(0);
  // Set once the note exists in the store, so a retry after a failed link write updates it.
  const [savedId, setSavedId] = useState<string | undefined>(undefined);
  const noteId = note?.id;
  const saving = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  // Stored links are loaded once per note; saving is held back until then so nothing is dropped.
  // Later live outputs of the note must not overwrite drafts the user has not saved yet.
  useEffect(() => {
    if (!noteId) return;
    let live = true;
    loadDrafts(store, noteId, tRef.current('note.noSummary')).then(
      (drafts) => {
        if (!live) return;
        setLinks(drafts);
        setStoredLinkIds(drafts.flatMap((d) => (d.id ? [d.id] : [])));
        setLinksReady(true);
      },
      (err: unknown) => {
        logActionError('notes', err);
        if (live) setLinksFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [store, noteId]);

  const checked = useMemo(() => {
    if (!def) return undefined;
    const parsed = def.fieldsSchema.safeParse(fields);
    if (!parsed.success) return undefined;
    let cards: number | undefined;
    try {
      cards = generateCardsChecked(def, parsed.data).length;
    } catch (err) {
      logActionError('notes', err);
    }
    return { issues: def.validate(parsed.data), cards };
  }, [def, fields]);
  const issues = attempted && checked ? checked.issues : NO_ISSUES;

  if (!def) {
    return <p role="status">{t('note.unknownType', { type: typeId })}</p>;
  }
  if (initial.failed) {
    return (
      <p role="alert" className="ka-notice ka-notice--error text-danger">
        {t('note.loadFailed')}
      </p>
    );
  }
  if (note && !canEdit(def, note)) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="ka-notice">
          {t('note.newerVersion')}
        </p>
        <p>{def.summary(initial.fields)}</p>
      </div>
    );
  }
  if (!view) {
    return (
      <p role="status" className="ka-notice">
        {t('note.noEditor', { type: t(def.labelKey) })}
      </p>
    );
  }
  const { Editor } = view;

  async function save() {
    // A double tap must not store the note twice.
    if (saving.current) return;
    saving.current = true;
    try {
      await saveOnce();
    } finally {
      saving.current = false;
    }
  }

  async function saveOnce() {
    if (!def) return;
    setError(null);
    setLinkError(null);
    setDropping(0);
    try {
      const parsed = parseFields(def, fields, def.version);
      const specs = generateCardsChecked(def, parsed);
      const existingId = note?.id ?? savedId;
      let linkFrom: string;
      if (existingId) {
        linkFrom = existingId;
        await store.notes.update(
          existingId,
          {
            fields: { ...(note?.fields ?? {}), ...(parsed as Record<string, unknown>) },
            typeVersion: def.version,
            tags: parseTags(tags),
            tier,
            sources: refs,
            extra,
            annotation,
          },
          specs,
        );
      } else {
        const created = await store.notes.create(
          {
            deckId,
            type: def.id,
            typeVersion: def.version,
            fields: parsed as Record<string, unknown>,
            tags: parseTags(tags),
            tier,
            sources: refs,
            ...(extra ? { extra } : {}),
            ...(annotation ? { annotation } : {}),
          },
          specs,
        );
        linkFrom = created.note.id;
        setSavedId(linkFrom);
      }
      // The note is stored by now; a failing link write must not make it look unsaved.
      let drafts = links;
      let stored = storedLinkIds;
      try {
        if (!linksFailed) {
          const removed = storedLinkIds.filter((id) => !links.some((l) => l.id === id));
          await applyLinkChanges(store, linkFrom, links, removed, {
            removed: (id) => {
              stored = stored.filter((s) => s !== id);
            },
            created: (index, id) => {
              drafts = drafts.map((d, i) => (i === index ? { ...d, id } : d));
              stored = [...stored, id];
            },
          });
        }
      } catch (err) {
        logActionError('notes', err);
        // Keep what was written: a retry must not create these links a second time.
        setLinks(drafts);
        setStoredLinkIds(stored);
        setLinkError(toKarteiError(err));
        return;
      }
      await navigate({ to: '/decks/$deckId', params: { deckId } });
    } catch (err) {
      logActionError('notes', err);
      setError(toKarteiError(err));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!def) return;
    setAttempted(true);
    if (checked && checked.issues.length > 0) return;
    if (!note) return void save();
    try {
      const parsed = parseFields(def, fields, def.version);
      const lost = await droppedCardsWithLogs(store, note.id, generateCardsChecked(def, parsed));
      if (lost.length > 0) {
        setDropping(lost.length);
        return;
      }
    } catch (err) {
      logActionError('notes', err);
      setError(toKarteiError(err));
      return;
    }
    await save();
  }

  const input = 'ka-input';
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      {note && (
        <p className="flex items-center gap-2 text-secondary">
          <Icon name={typeIcon(def)} size={18} />
          {t(def.labelKey)}
        </p>
      )}
      <Editor fields={fields} onChange={setFields} issues={issues} />
      {checked?.cards !== undefined && (
        <p className="text-secondary" data-testid="card-count">
          {t('note.generates', { count: checked.cards })}
        </p>
      )}
      {issues.length > 0 && <p className="text-danger">{t('note.validation.blocked')}</p>}
      <details className="flex flex-col gap-3">
        <summary className="cursor-pointer font-medium">{t('note.more')}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            {t('note.tags')}
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder={t('note.tagsHint')}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t('note.tier')}
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value as Tier)}
              className={input}
            >
              <option value="kern">{t('note.tierKern')}</option>
              <option value="vertiefung">{t('note.tierVertiefung')}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t('note.extra')}
            <textarea
              rows={2}
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t('note.annotation')}
            <textarea
              rows={2}
              value={annotation}
              onChange={(e) => setAnnotation(e.target.value)}
              className={input}
            />
          </label>
          <SourceRefsEditor value={refs} onChange={setRefs} />
        </div>
      </details>
      {linksFailed ? (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('links.editor.loadFailed')}
        </p>
      ) : (
        <LinksEditor noteId={note?.id} value={links} onChange={setLinks} />
      )}
      <ActionErrorNotice error={linkError} lead={t('links.editor.saveFailed')} />
      <ActionErrorNotice error={error} lead={t('note.saveError')} />
      {dropping > 0 && (
        <Dialog role="alertdialog" labelledBy="note-drop-title" className="max-w-none">
          <h3 id="note-drop-title" className="font-semibold">
            {t('note.dropTitle')}
          </h3>
          <p>{t('note.dropBody', { count: dropping })}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void save()} className="ka-btn ka-btn--danger">
              {t('note.dropConfirm')}
            </button>
            <button
              type="button"
              onClick={() => setDropping(0)}
              className="ka-btn ka-btn--secondary"
            >
              {t('common.cancel')}
            </button>
          </div>
        </Dialog>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!linksReady && !linksFailed}
          className="ka-btn ka-btn--primary"
        >
          {t('common.save')}
        </button>
        <Link to="/decks/$deckId" params={{ deckId }} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </Link>
      </div>
    </form>
  );
}

export function NewNotePage() {
  const { t } = useTranslation();
  usePageTitle(t('note.newTitle'));
  const { deckId } = useParams({ from: '/decks/$deckId/notes/new' });
  const { typ } = useSearch({ from: '/decks/$deckId/notes/new' });
  const live = useLive((s) => s.decks.get(deckId), [deckId], { critical: true });
  const types = cardTypeRegistry.list();
  const [typeId, setTypeId] = useState(
    () => (types.find((def) => def.id === typ) ?? types[0])?.id ?? '',
  );
  return (
    <section className="flex flex-col gap-3">
      <Link to="/decks/$deckId" params={{ deckId }} className="ka-link">
        {t('note.backToDeck')}
      </Link>
      <h2 className="text-2xl font-semibold">{t('note.newTitle')}</h2>
      {live.status === 'ready' && !live.value && <p>{t('deck.notFound')}</p>}
      <div
        role="radiogroup"
        aria-label={t('note.type')}
        className="ka-tabs"
        style={{
          borderRadius: 'var(--ka-radius-l)',
          gridAutoFlow: 'row',
          gridTemplateColumns: 'repeat(auto-fit, minmax(9rem, 1fr))',
        }}
      >
        {types.map((def) => (
          <button
            key={def.id}
            type="button"
            role="radio"
            aria-checked={def.id === typeId}
            onClick={() => setTypeId(def.id)}
            className={`ka-tab gap-2${def.id === typeId ? ' active' : ''}`}
          >
            <Icon name={typeIcon(def)} size={18} className="shrink-0" />
            {t(def.labelKey)}
          </button>
        ))}
      </div>
      {live.status === 'ready' && live.value && (
        <NoteForm key={typeId} deckId={deckId} note={undefined} typeId={typeId} />
      )}
    </section>
  );
}

export function EditNotePage() {
  const { t } = useTranslation();
  usePageTitle(t('note.editTitle'));
  const { noteId } = useParams({ from: '/notes/$noteId' });
  // Loaded once: later live updates must not overwrite what the user is typing.
  const live = useLive((s) => s.notes.get(noteId), [noteId], { critical: true });
  const note = live.status === 'ready' ? live.value : undefined;
  return (
    <section className="flex flex-col gap-3">
      {note ? (
        <Link to="/decks/$deckId" params={{ deckId: note.deckId }} className="ka-link">
          {t('note.backToDeck')}
        </Link>
      ) : (
        <Link to="/decks" className="ka-link">
          {t('common.back')}
        </Link>
      )}
      <h2 className="text-2xl font-semibold">{t('note.editTitle')}</h2>
      {live.status === 'ready' && !note && <p>{t('note.notFound')}</p>}
      {note && <NoteForm key={note.id} deckId={note.deckId} note={note} typeId={note.type} />}
    </section>
  );
}
