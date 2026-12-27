import { HeaderBack } from '../HeaderBack';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  buildDeckTree,
  compareByPosition,
  shownDeckIds,
  archivedDeckIds,
  isMarked,
  reorder,
  toKarteiError,
  type Card,
  type Id,
  type Note,
} from '@kartei/core';
import { parseFields } from '@kartei/card-types';
import { deckOverview, loadStudyContext } from '@kartei/session';
import { Icon, deckStyleVars } from '@kartei/ui';
import { DeckIcon } from '../icons/DeckIcon';
import { ModalScrim } from '../a11y/ModalScrim';
import { ExportDialog } from '../data/ExportDialog';
import { cardTypeRegistry } from '../card-types/registry';
import { deckPaths } from '../browser/rows';
import { moveNotes } from '../browser/actions';
import { MoveNoteDialog } from './MoveNoteDialog';
import { DeckEditor, type DeckEditorValue } from './DeckEditor';
import { deckPatch } from './deckPatch';
import { DeckToday } from './DeckToday';
import { NoteList, type NoteItem } from './NoteList';
import { useStore } from '../store/StoreProvider';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { useLive } from '../store/useLive';
import { Mascot } from '../theme/mascot';
import { LinkedFrom } from '../links/LinkedFrom';
import { DeckSettingsPanel } from '../presets/DeckSettingsPanel';
import { ExamHint } from '../exams/ExamHint';
import { MARKED_LIST, markedCardIds } from '../study/marked';
import { usePageTitle } from '../pageTitle';

/** Title of a note; `repeated` are titles many notes of the list share (see `summary`). */
export function summaryOf(note: Note, repeated?: ReadonlySet<string>): string | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def) return undefined;
  try {
    return def.summary(parseFields(def, note.fields, note.typeVersion), repeated);
  } catch {
    return undefined;
  }
}

/** What a search looks through, if the card type says so (see `searchTexts`). */
export function searchTextsOf(note: Note): string[] | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def?.searchTexts) return undefined;
  try {
    return def.searchTexts(parseFields(def, note.fields, note.typeVersion));
  } catch {
    return undefined;
  }
}

/** From this many notes on, a shared title is a topic and does not tell the cards apart. */
const REPEATED_FROM = 3;

function repeatedTitles(notes: readonly Note[]): ReadonlySet<string> {
  const seen = new Map<string, number>();
  for (const note of notes) {
    const title = summaryOf(note);
    if (title) seen.set(title, (seen.get(title) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n >= REPEATED_FROM).map(([title]) => title));
}

/** Rows of the card list in the order of the deck. */
function noteItems(notes: readonly Note[], all: readonly Card[]): NoteItem[] {
  const cardsOf = new Map<Id, Card[]>();
  for (const card of all) {
    const list = cardsOf.get(card.noteId);
    if (list) list.push(card);
    else cardsOf.set(card.noteId, [card]);
  }
  const repeated = repeatedTitles(notes);
  return notes
    .map((note) => {
      const cards = cardsOf.get(note.id) ?? [];
      const first = [...cards].sort((x, y) => x.ordinal - y.ordinal)[0];
      return {
        note,
        summary: summaryOf(note, repeated),
        cardCount: cards.length,
        canStudy: cards.some((c) => !c.suspended),
        marked: cards.some(isMarked),
        firstCardId: first?.id,
        position: first?.position ?? '',
      };
    })
    .sort((x, y) =>
      compareByPosition(
        { id: x.note.id, position: x.position },
        { id: y.note.id, position: y.position },
      ),
    );
}

const TABS = [
  { tab: undefined, label: 'deck.tabCards' },
  { tab: 'einstellungen', label: 'deck.tabSettings' },
] as const;

/** Deck page: study, share, the card list and the learning settings in a second view. */
export function DeckPage() {
  const { t } = useTranslation();
  const store = useStore();
  const { deckId } = useParams({ from: '/decks/$deckId' });
  const { tab } = useSearch({ from: '/decks/$deckId' });
  const [sorting, setSorting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const edit = useAction('decks');
  const [withChildren, setWithChildren] = useState(true);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const { error, run } = useAction('decks');
  const [moving, setMoving] = useState<Note | null>(null);
  const [moved, setMoved] = useState<{ name: string; deck: string } | null>(null);
  // The card stays where it is: moving would lose cards this app version does not understand.
  const [notMovable, setNotMovable] = useState(false);
  const move = useAction('decks');

  const live = useLive(
    async (s) => {
      const decks = await s.decks.list();
      const deck = decks.find((d) => d.id === deckId);
      if (!deck)
        return {
          deck: undefined,
          names: new Map<string, string>(),
          paths: [],
          notes: [],
          cards: [],
          hasChildren: false,
          archived: false,
        };
      const ids = withChildren ? shownDeckIds(buildDeckTree(decks), deckId) : [deckId];
      const notes = await s.notes.listByDecks(ids);
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      const hasChildren = decks.some((d) => d.parentId === deckId);
      const names = new Map(decks.map((d) => [d.id, d.name]));
      return {
        deck,
        names,
        paths: deckPaths(decks),
        notes,
        cards,
        hasChildren,
        archived: archivedDeckIds(decks).has(deckId),
      };
    },
    [deckId, withChildren],
    { critical: true },
  );

  const counts = useLive(
    async (s) => {
      const ctx = await loadStudyContext(s, new Date());
      return { today: deckOverview(ctx).get(deckId), marked: markedCardIds(ctx, deckId, 0).length };
    },
    [deckId],
  );
  const count = counts.status === 'ready' ? counts.value.today : undefined;
  const marked = counts.status === 'ready' ? counts.value.marked : 0;

  /** The editor stays open until the deck is stored, so a failure never costs the input. */
  async function saveDeck(value: DeckEditorValue) {
    const done = await edit.runOnce(() => store.decks.update(deckId, deckPatch(data?.deck, value)));
    if (done) setEditing(false);
  }

  async function confirmDelete() {
    const note = deleting;
    setDeleting(null);
    if (!note) return;
    await run(() => store.notes.softDelete(note.id));
  }

  const nameOf = (note: Note) =>
    items.find((i) => i.note.id === note.id)?.summary || t('note.noSummary');

  async function changeDeck(target: { id: string; path: string }) {
    const note = moving;
    if (!note) return;
    setNotMovable(false);
    const done = await move.runOnce(async () => {
      const result = await moveNotes(store, [note.id], target.id);
      if (result.error !== undefined) throw toKarteiError(result.error);
      if (result.skipped > 0) {
        setNotMovable(true);
        return;
      }
      setMoved({ name: nameOf(note), deck: target.path });
      setMoving(null);
    });
    if (!done) setMoved(null);
  }
  function askForDeck(note: Note | null) {
    move.clear();
    setNotMovable(false);
    setMoved(null);
    setMoving(note);
  }

  const data = live.status === 'ready' ? live.value : undefined;
  usePageTitle(data?.deck?.name);
  // Reading every title is work for thousands of notes: only when the data changed.
  const items = useMemo(() => noteItems(data?.notes ?? [], data?.cards ?? []), [data]);

  /** Moves a note to `index`: writes the position of its first card (one field, ADR 0005). */
  async function moveNote(id: string, index: number) {
    const changes = reorder(
      items.map((i) => ({ id: i.note.id, position: i.position })),
      id,
      index,
    );
    await run(async () => {
      for (const change of changes) {
        const cardId = items.find((i) => i.note.id === change.id)?.firstCardId;
        if (cardId) await store.cards.update(cardId, { position: change.position });
      }
    });
  }

  const canStudy = data?.archived === false && (items.length !== 0 || data.hasChildren);

  return (
    <section className="flex flex-col gap-5">
      <HeaderBack to="/decks" label={t('common.back')} />
      {data && !data.deck && <p>{t('deck.notFound')}</p>}
      {data?.deck && (
        <>
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label={t('deck.editNamed', { name: data.deck.name })}
              title={t('deck.editTitle')}
              onClick={() => {
                edit.clear();
                setEditing(true);
              }}
              className="ka-deck-edit ka-focusable"
            >
              <span
                aria-hidden="true"
                className={`ka-deck-dot flex size-12 items-center justify-center ${data.deck.color ? 'text-[var(--ka-on-primary)]' : 'text-secondary'}`}
                style={data.deck.color ? deckStyleVars(data.deck.color) : undefined}
              >
                <DeckIcon value={data.deck.icon} />
              </span>
              <span className="ka-deck-edit__pen">
                <Icon name="edit" size={16} />
              </span>
            </button>
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-2xl font-semibold break-words">{data.deck.name}</h2>
              {count && (
                <p className="text-sm text-muted" data-testid="deck-page-counts">
                  {t('note.cardCount', { count: count.total })}
                </p>
              )}
              {count && count.total !== 0 && count.session !== count.total && !data.archived && (
                <DeckToday deckId={deckId} count={count} />
              )}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {canStudy && (
              <Link
                to="/study/$deckId"
                params={{ deckId }}
                data-shortcut="l"
                aria-keyshortcuts="L"
                className="ka-btn ka-btn--primary mr-2 flex-1 sm:flex-none sm:px-10"
              >
                <Icon name="play" size={16} />
                {t('study.start')}
              </Link>
            )}
            <Link
              to="/decks/$deckId/notes/new"
              params={{ deckId }}
              data-shortcut="n"
              aria-keyshortcuts="N"
              aria-label={t('note.new')}
              title={t('note.new')}
              className={`ka-btn ${items.length > 0 ? 'ka-btn--quiet ka-btn--icon' : 'ka-btn--primary'}`}
            >
              <Icon name="plus" />
              {items.length === 0 && t('note.new')}
            </Link>
            <button
              type="button"
              aria-label={t('deck.share')}
              title={t('deck.share')}
              className="ka-btn ka-btn--quiet ka-btn--icon"
              onClick={() => setSharing(true)}
            >
              <Icon name="share" size={20} />
            </button>
          </div>
          {marked > 0 && (
            <Link
              to="/study/$deckId"
              params={{ deckId }}
              search={{ list: MARKED_LIST }}
              className="ka-link inline-flex min-h-11 items-center gap-2 self-start"
            >
              <Icon name="flag" size={16} />
              {t('mark.study', { count: marked })}
            </Link>
          )}
          <div className="flex items-center gap-2">
            <nav aria-label={t('deck.tabs')} className="ka-tabs min-w-0 flex-1">
              {/* Links, so the back button and a reload keep the view. */}
              {TABS.map((item) => (
                <Link
                  key={item.label}
                  to="/decks/$deckId"
                  params={{ deckId }}
                  search={item.tab ? { tab: item.tab } : {}}
                  activeOptions={{ exact: true, includeSearch: true }}
                  replace
                  className="ka-tab"
                >
                  {t(item.label)}
                </Link>
              ))}
            </nav>
            {tab !== 'einstellungen' && items.length !== 0 && (
              <button
                type="button"
                aria-pressed={sorting}
                aria-label={t(sorting ? 'note.sortDone' : 'note.sort')}
                title={t(sorting ? 'note.sortDone' : 'note.sort')}
                disabled={items.length === 1}
                onClick={() => setSorting((v) => !v)}
                className={`ka-btn ka-btn--icon ${sorting ? 'ka-btn--primary' : 'ka-btn--quiet'}`}
              >
                <Icon name={sorting ? 'check' : 'sort'} />
              </button>
            )}
          </div>
          {tab === 'einstellungen' ? (
            <DeckSettingsPanel deckId={deckId} />
          ) : (
            <>
              <ExamHint deckId={deckId} />
              {data.hasChildren && (
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={withChildren}
                    onChange={(e) => setWithChildren(e.target.checked)}
                    className="size-5 accent-[var(--ka-primary)]"
                  />
                  {t('note.withChildren')}
                </label>
              )}
              <ActionErrorNotice error={error} lead={t('note.saveError')} />
              {moved && (
                <p role="status" className="ka-notice">
                  {t('note.move.done', moved)}
                </p>
              )}
              {items.length === 0 && (
                <div className="ka-glass flex flex-col items-center gap-2 px-5 py-6 text-center">
                  <Mascot mood="curious" size={120} label={t('aeffchen.curious')} />
                  <p>{t('note.empty')}</p>
                  <p className="text-sm text-muted">{t('note.emptyHint')}</p>
                </div>
              )}
              {items.length > 0 && (
                <NoteList
                  items={items}
                  deckId={deckId}
                  names={data.names}
                  withChildren={withChildren}
                  canChangeDeck={data.paths.length > 1}
                  canStudy={!data.archived}
                  sorting={sorting}
                  onMove={(id, index) => void moveNote(id, index)}
                  onChangeDeck={askForDeck}
                  onDelete={setDeleting}
                />
              )}
              <LinkedFrom deckId={deckId} />
            </>
          )}
          {editing && (
            <ModalScrim onClose={() => setEditing(false)}>
              <DeckEditor
                mode="edit"
                initial={{
                  name: data.deck.name,
                  color: data.deck.color,
                  icon: data.deck.icon,
                }}
                busy={edit.busy}
                notice={<ActionErrorNotice error={edit.error} lead={t('deck.error')} />}
                onSubmit={(value) => void saveDeck(value)}
                onCancel={() => setEditing(false)}
              />
            </ModalScrim>
          )}
          {sharing && (
            <ModalScrim onClose={() => setSharing(false)}>
              <ExportDialog
                decks={[data.deck]}
                fixedDeck={data.deck}
                onClose={() => setSharing(false)}
              />
            </ModalScrim>
          )}
        </>
      )}
      {moving && data && (
        <MoveNoteDialog
          name={nameOf(moving)}
          decks={data.paths.filter((d) => d.id !== moving.deckId)}
          busy={move.busy}
          notice={
            notMovable ? (
              <p role="alert" className="ka-notice ka-notice--warning">
                {t('note.move.skipped')}
              </p>
            ) : (
              <ActionErrorNotice error={move.error} lead={t('note.saveError')} />
            )
          }
          onMove={(id) => {
            const target = data.paths.find((d) => d.id === id);
            if (target) void changeDeck(target);
          }}
          onCancel={() => askForDeck(null)}
        />
      )}
      {deleting && (
        <ModalScrim onClose={() => setDeleting(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="note-delete-title"
            className="ka-dialog"
          >
            <h3 id="note-delete-title" className="font-semibold">
              {t('note.deleteTitle')}
            </h3>
            <p>{t('note.deleteBody')}</p>
            <div className="flex gap-2">
              <button
                type="button"
                data-autofocus
                onClick={() => setDeleting(null)}
                className="ka-btn ka-btn--secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                className="ka-btn ka-btn--danger"
              >
                {t('note.deleteConfirm')}
              </button>
            </div>
          </div>
        </ModalScrim>
      )}
    </section>
  );
}
