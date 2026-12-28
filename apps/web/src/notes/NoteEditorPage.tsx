import { HeaderBack } from '../HeaderBack';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { canEdit, generateCardsChecked, parseFields, type FieldIssue } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { cardIdFor, newId, toKarteiError, type KarteiError, type Note } from '@kartei/core';
import type { StudyEntry } from '@kartei/session';
import { ModalScrim } from '../a11y/ModalScrim';
import type { FromBrowser } from '../browser/search';
import { draftCards } from '../study/viewCards';
import { DeskContext } from '../card-types/writing/desk';
import { DraftPreview } from './DraftPreview';
import { LeaveQuestion } from '../a11y/LeaveQuestion';
import { MoreSheet, type NoteDetails } from './MoreSheet';
import { parseTags } from './tags';
import { TypeChoice } from './TypeChoice';
import { useAboveKeyboard, useWriting } from './useWriting';
import { cardTypeIcon, cardTypeRegistry, viewFor } from '../card-types/registry';
import { useStore } from '../store/StoreProvider';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { droppedCardsWithLogs } from './reconcile';
import { applyLinkChanges, loadDrafts, type LinkDraft } from '../links/draft';
import { usePageTitle } from '../pageTitle';

const NO_ISSUES: readonly FieldIssue[] = [];

/** Where the editor was opened: a card list or, with `karte`, the view of a card. */
interface Origin extends FromBrowser {
  stapel: string;
  karte?: string;
  nur?: 'stapel';
}

/** Link target of the origin; `karte` may differ because editing can take a card away. */
const cardViewOf = ({ stapel, nur, liste }: Origin, karte: string) => ({
  to: '/decks/$deckId/ansehen' as const,
  params: { deckId: stapel },
  search: { karte, ...(nur ? { nur } : {}), ...(liste ? { liste } : {}) },
});

/** What the way back is called. */
function backLabel(origin: Origin) {
  if (origin.karte !== undefined) return 'note.backToCard';
  return origin.liste ? 'note.backToBrowser' : 'note.backToDeck';
}

function originTarget(origin: Origin) {
  if (origin.karte !== undefined) return cardViewOf(origin, origin.karte);
  return origin.liste
    ? { to: '/karten' as const, search: origin.liste }
    : { to: '/decks/$deckId' as const, params: { deckId: origin.stapel } };
}

interface FormProps {
  deckId: string;
  origin: Origin;
  /** Existing note (edit) or undefined (create). */
  note: Note | undefined;
  /** Card type of the note; new notes start with it and can change it. */
  firstType: string;
}

interface Content {
  fields: unknown;
  failed: boolean;
}

/** Fields the editor starts with. Stored fields that do not parse are never replaced. */
function startContent(typeId: string, note: Note | undefined): Content {
  const def = cardTypeRegistry.get(typeId);
  if (!def) return { fields: undefined, failed: false };
  if (!note) return { fields: def.emptyFields(), failed: false };
  try {
    return { fields: parseFields(def, note.fields, note.typeVersion), failed: false };
  } catch (err) {
    logActionError('notes', err);
    return { fields: undefined, failed: true };
  }
}

function NoteForm({ deckId, origin, note, firstType }: FormProps) {
  const { t } = useTranslation();
  const store = useStore();
  const navigate = useNavigate();
  const [typeId, setTypeId] = useState(firstType);
  const def = cardTypeRegistry.get(typeId);
  const view = viewFor(typeId);
  const [initial] = useState(() => startContent(firstType, note));
  const [fields, setFields] = useState<unknown>(initial.fields);
  // Texts of the other card types that were tried, so that switching never loses anything.
  const others = useRef(new Map<string, { fields: unknown; start: unknown }>());
  const start = useRef<unknown>(initial.fields);
  const [details, setDetails] = useState<NoteDetails>(() => ({
    tags: note?.tags.join(', ') ?? '',
    tier: note?.tier ?? 'kern',
    extra: note?.extra ?? '',
    annotation: note?.annotation ?? '',
    refs: [...(note?.sources ?? [])],
  }));
  const startDetails = useRef(details);
  const { tags, tier, extra, annotation, refs } = details;
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const startLinks = useRef<LinkDraft[]>([]);
  const [storedLinkIds, setStoredLinkIds] = useState<string[]>([]);
  const [linksReady, setLinksReady] = useState(!note);
  const [linksFailed, setLinksFailed] = useState(false);
  const [linkError, setLinkError] = useState<KarteiError | null>(null);
  const [error, setError] = useState<KarteiError | null>(null);
  // Issues appear after the first save attempt and then follow every edit.
  const [attempted, setAttempted] = useState(false);
  // Counts blocked attempts, so every one of them leads to the first problem again.
  const [blocked, setBlocked] = useState(0);
  const [dropping, setDropping] = useState(0);
  const [preview, setPreview] = useState<StudyEntry[] | null>(null);
  // Set once the note exists in the store, so a retry after a failed link write updates it.
  const [savedId, setSavedId] = useState<string | undefined>(undefined);
  const noteId = note?.id;
  const saving = useRef(false);
  // Set right before the way out after saving: nothing is lost then.
  const saved = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const formId = useId();
  const { active, setActive } = useWriting(dock);
  useAboveKeyboard(dock);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [options, setOptions] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  const desk = useMemo(
    () => ({ active, setActive, tools, options }),
    [active, setActive, tools, options],
  );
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
        startLinks.current = drafts;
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

  // The buttons stay on screen while the message may be far up or down the form.
  useEffect(() => {
    if (blocked === 0 && !error && !linkError) return;
    form.current?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: 'center' });
  }, [blocked, error, linkError]);

  const closed = (reason: ReactNode) => (
    <div className="flex flex-col gap-4">
      <EditorBar origin={origin} />
      {reason}
    </div>
  );
  if (!def) {
    return closed(<p role="status">{t('note.unknownType', { type: typeId })}</p>);
  }
  if (initial.failed) {
    return closed(
      <p role="alert" className="ka-notice ka-notice--error text-danger">
        {t('note.loadFailed')}
      </p>,
    );
  }
  if (note && !canEdit(def, note)) {
    return closed(
      <div className="flex flex-col gap-3">
        <p role="status" className="ka-notice">
          {t('note.newerVersion')}
        </p>
        <p>{def.summary(initial.fields)}</p>
      </div>,
    );
  }
  if (!view) {
    return closed(
      <p role="status" className="ka-notice">
        {t('note.noEditor', { type: t(def.labelKey) })}
      </p>,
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
        // Only the links are still missing; everything else is safe by now.
        start.current = fields;
        startDetails.current = details;
        startLinks.current = drafts.filter((d) => d.id && stored.includes(d.id));
        others.current.clear();
        setLinkError(toKarteiError(err));
        return;
      }
      saved.current = true;
      if (origin.karte === undefined && origin.liste) {
        await navigate({ to: '/karten', search: origin.liste });
      } else if (origin.karte === undefined) {
        await navigate({ to: '/decks/$deckId', params: { deckId: origin.stapel } });
      } else {
        const kept = specs.some((spec) => cardIdFor(linkFrom, spec.key) === origin.karte);
        await navigate(cardViewOf(origin, kept ? origin.karte : linkFrom));
      }
    } catch (err) {
      logActionError('notes', err);
      setError(toKarteiError(err));
    }
  }

  function hasUnsaved(): boolean {
    if (saved.current) return false;
    const now = [fields, details, links, ...[...others.current.values()].map((o) => o.fields)];
    const then = [
      start.current,
      startDetails.current,
      startLinks.current,
      ...[...others.current.values()].map((o) => o.start),
    ];
    return JSON.stringify(now) !== JSON.stringify(then);
  }

  function changeType(next: string) {
    if (next === typeId) return;
    others.current.set(typeId, { fields, start: start.current });
    const known = others.current.get(next);
    others.current.delete(next);
    const content = known?.fields ?? startContent(next, undefined).fields;
    start.current = known ? known.start : content;
    setActive(null);
    setAttempted(false);
    setFields(content);
    setTypeId(next);
  }

  /** Shows what is missing; answers whether the input cannot be used yet. */
  function isBlocked(): boolean {
    setAttempted(true);
    if (!checked || checked.issues.length === 0) return false;
    // The messages stand on the card.
    setMore(false);
    setBlocked((n) => n + 1);
    return true;
  }

  async function openPreview() {
    if (!def || isBlocked()) return;
    setError(null);
    try {
      const parsed = parseFields(def, fields, def.version) as Record<string, unknown>;
      const draft = {
        type: def.id,
        typeVersion: def.version,
        fields: parsed,
        tags: parseTags(tags),
        tier,
        sources: refs,
        extra,
        annotation,
      };
      const specs = generateCardsChecked(def, parsed);
      setMore(false);
      setPreview(await draftCards(store, deckId, note?.id ?? savedId ?? newId(), draft, specs));
    } catch (err) {
      logActionError('notes', err);
      setError(toKarteiError(err));
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!def) return;
    if (isBlocked()) return;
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

  const tagCount = parseTags(tags).length;
  const summary = [
    tagCount !== 0 && t('note.detail.tagCount', { count: tagCount }),
    extra.trim() && t('note.detail.extraShort'),
    annotation.trim() && t('note.detail.annotationShort'),
    refs.length !== 0 && t('note.detail.sources', { count: refs.length }),
    links.length !== 0 && t('note.detail.links', { count: links.length }),
  ].filter(Boolean);
  return (
    <form
      ref={form}
      id={formId}
      onSubmit={(e) => void submit(e)}
      className="flex flex-col gap-4"
      data-writing={active !== null || undefined}
    >
      <EditorBar origin={origin}>
        {note || savedId ? (
          <p className="ka-type-choice">
            <Icon name={cardTypeIcon(def.icon)} size={18} className="flex-none" />
            <span className="truncate">{t(def.labelKey)}</span>
          </p>
        ) : (
          <TypeChoice typeId={typeId} onType={changeType} />
        )}
        <button
          type="submit"
          disabled={!linksReady && !linksFailed}
          className="ka-btn ka-btn--primary"
        >
          {t('common.save')}
        </button>
      </EditorBar>
      <DeskContext.Provider value={desk}>
        <section aria-label={t('note.content')} className="ka-card ka-write-card">
          <Editor key={typeId} fields={fields} onChange={setFields} issues={issues} />
        </section>
      </DeskContext.Provider>
      {issues.length > 0 && <p className="px-1 text-danger">{t('note.validation.blocked')}</p>}
      {linksFailed && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('links.editor.loadFailed')}
        </p>
      )}
      <ActionErrorNotice error={linkError} lead={t('links.editor.saveFailed')} />
      <ActionErrorNotice error={error} lead={t('note.saveError')} />
      {dropping > 0 && (
        <ModalScrim onClose={() => setDropping(0)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="note-drop-title"
            className="ka-dialog"
          >
            <h3 id="note-drop-title" className="font-semibold">
              {t('note.dropTitle')}
            </h3>
            <p>{t('note.dropBody', { count: dropping })}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                data-autofocus
                onClick={() => setDropping(0)}
                className="ka-btn ka-btn--secondary"
              >
                {t('common.cancel')}
              </button>
              <button type="button" onClick={() => void save()} className="ka-btn ka-btn--danger">
                {t('note.dropConfirm')}
              </button>
            </div>
          </div>
        </ModalScrim>
      )}
      {preview && <DraftPreview entries={preview} onClose={() => setPreview(null)} />}
      {more && (
        <DeskContext.Provider value={null}>
          <MoreSheet
            details={details}
            onDetails={(change) => setDetails((now) => ({ ...now, ...change }))}
            noteId={note?.id}
            links={linksFailed ? undefined : links}
            onLinks={setLinks}
            cards={checked?.cards}
            optionsRef={setOptions}
            onPreview={() => void openPreview()}
            onClose={() => setMore(false)}
          />
        </DeskContext.Provider>
      )}
      <LeaveQuestion hasUnsaved={hasUnsaved} />
      <div
        ref={dock}
        className="ka-write-dock"
        // Keeps the cursor in the text (and the keyboard on the screen) while a tool is tapped.
        onMouseDown={(e) => {
          if (active !== null && (e.target as Element).closest('button')) e.preventDefault();
        }}
      >
        {active === null ? (
          <button type="button" onClick={() => setMore(true)} className="ka-more-row">
            <Icon name="sliders" size={20} className="flex-none" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{t('note.more.open')}</span>{' '}
              <span className="truncate text-sm text-muted">
                {summary.length > 0 ? summary.join(' · ') : t('note.more.none')}
              </span>
            </span>
            <Icon name="up" size={20} className="flex-none" />
          </button>
        ) : (
          <div role="toolbar" aria-label={t('note.writing')} className="ka-writing">
            <div ref={setTools} className="min-w-0 flex-1" />
            <button
              type="button"
              aria-label={t('note.more.done')}
              title={t('note.more.done')}
              onClick={() => {
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                setActive(null);
              }}
              className="ka-tool ka-tool--done"
            >
              <Icon name="check" size={20} />
            </button>
          </div>
        )}
      </div>
    </form>
  );
}

/** Line at the top of the editor: way back, card type and saving. */
function EditorBar({ origin, children }: { origin: Origin; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="ka-editor-bar">
      <Link
        {...originTarget(origin)}
        aria-label={t(backLabel(origin))}
        title={t(backLabel(origin))}
        className="ka-btn ka-btn--glass ka-btn--icon"
      >
        <Icon name="close" />
      </Link>
      {children}
    </div>
  );
}

/** The card has the screen to itself, as while studying. */
function useFocusMode(on: boolean) {
  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset['focus'] = 'study';
    return () => {
      delete document.documentElement.dataset['focus'];
    };
  }, [on]);
}

export function NewNotePage() {
  const { t } = useTranslation();
  usePageTitle(t('note.newTitle'));
  const { deckId } = useParams({ from: '/decks/$deckId/notes/new' });
  const { typ } = useSearch({ from: '/decks/$deckId/notes/new' });
  const live = useLive((s) => s.decks.get(deckId), [deckId], { critical: true });
  const ready = live.status === 'ready' && live.value !== undefined;
  useFocusMode(ready);
  const types = cardTypeRegistry.list();
  return (
    <section>
      <h2 className="sr-only">{t('note.newTitle')}</h2>
      {ready ? (
        <NoteForm
          deckId={deckId}
          origin={{ stapel: deckId }}
          note={undefined}
          firstType={(types.find((def) => def.id === typ) ?? types[0])?.id ?? ''}
        />
      ) : (
        <HeaderBack to="/decks/$deckId" params={{ deckId }} label={t('note.backToDeck')} />
      )}
      {live.status === 'ready' && !live.value && <p>{t('deck.notFound')}</p>}
    </section>
  );
}

export function EditNotePage() {
  const { t } = useTranslation();
  usePageTitle(t('note.editTitle'));
  const { noteId } = useParams({ from: '/notes/$noteId' });
  const { stapel, karte, nur, liste } = useSearch({ from: '/notes/$noteId' });
  // Loaded once: later live updates must not overwrite what the user is typing.
  const live = useLive((s) => s.notes.get(noteId), [noteId], { critical: true });
  const note = live.status === 'ready' ? live.value : undefined;
  useFocusMode(note !== undefined);
  const origin: Origin | undefined = note && {
    stapel: stapel ?? note.deckId,
    ...(stapel && karte ? { karte } : {}),
    ...(nur ? { nur } : {}),
    ...(liste ? { liste } : {}),
  };
  return (
    <section>
      <h2 className="sr-only">{t('note.editTitle')}</h2>
      {!origin && <HeaderBack to="/decks" label={t('common.back')} />}
      {live.status === 'ready' && !note && <p>{t('note.notFound')}</p>}
      {note && origin && (
        <NoteForm
          key={note.id}
          deckId={note.deckId}
          origin={origin}
          note={note}
          firstType={note.type}
        />
      )}
    </section>
  );
}
