import { useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  buildDeckTree,
  compareByPosition,
  descendantIds,
  isMarked,
  reorder,
  type Note,
} from '@kartei/core';
import { parseFields } from '@kartei/card-types';
import { deckCounts, loadStudyContext } from '@kartei/session';
import { Icon, deckStyleVars } from '@kartei/ui';
import { DeckIcon } from '../icons/DeckIcon';
import { ModalScrim } from '../a11y/ModalScrim';
import { ExportDialog } from '../data/ExportDialog';
import { cardTypeRegistry } from '../card-types/registry';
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

export function summaryOf(note: Note): string | undefined {
  const def = cardTypeRegistry.get(note.type);
  if (!def) return undefined;
  try {
    return def.summary(parseFields(def, note.fields, note.typeVersion));
  } catch {
    return undefined;
  }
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
  const [withChildren, setWithChildren] = useState(true);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const { error, run } = useAction('decks');

  const live = useLive(
    async (s) => {
      const decks = await s.decks.list();
      const deck = decks.find((d) => d.id === deckId);
      if (!deck)
        return {
          deck: undefined,
          names: new Map<string, string>(),
          notes: [],
          cards: [],
          hasChildren: false,
        };
      const ids = withChildren ? descendantIds(buildDeckTree(decks), deckId) : [deckId];
      const notes = await s.notes.listByDecks(ids);
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      const hasChildren = decks.some((d) => d.parentId === deckId);
      return { deck, names: new Map(decks.map((d) => [d.id, d.name])), notes, cards, hasChildren };
    },
    [deckId, withChildren],
    { critical: true },
  );

  const counts = useLive(
    async (s) => {
      const ctx = await loadStudyContext(s, new Date());
      return { today: deckCounts(ctx).get(deckId), marked: markedCardIds(ctx, deckId, 0).length };
    },
    [deckId],
  );
  const count = counts.status === 'ready' ? counts.value.today : undefined;
  const marked = counts.status === 'ready' ? counts.value.marked : 0;

  async function confirmDelete() {
    const note = deleting;
    setDeleting(null);
    if (!note) return;
    await run(() => store.notes.softDelete(note.id));
  }

  const data = live.status === 'ready' ? live.value : undefined;
  usePageTitle(data?.deck?.name);
  const items: NoteItem[] = (data?.notes ?? [])
    .map((note) => {
      const cards = (data?.cards ?? []).filter((c) => c.noteId === note.id);
      const first = [...cards].sort((x, y) => x.ordinal - y.ordinal)[0];
      return {
        note,
        summary: summaryOf(note),
        cardCount: cards.length,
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

  const canStudy = items.length > 0 || data?.hasChildren === true;

  return (
    <section className="flex flex-col gap-5">
      <Link to="/decks" className="ka-link">
        {t('common.back')}
      </Link>
      {data && !data.deck && <p>{t('deck.notFound')}</p>}
      {data?.deck && (
        <>
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`ka-deck-dot flex size-12 items-center justify-center ${data.deck.color ? 'text-[var(--ka-on-primary)]' : 'text-secondary'}`}
              style={data.deck.color ? deckStyleVars(data.deck.color) : undefined}
            >
              <DeckIcon value={data.deck.icon} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-2xl font-semibold break-words">{data.deck.name}</h2>
              {count && (
                <p className="text-sm text-muted" data-testid="deck-page-counts">
                  {t('study.counts', { due: count.due, new: count.new })}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canStudy && (
              <Link
                to="/study/$deckId"
                params={{ deckId }}
                data-shortcut="l"
                aria-keyshortcuts="L"
                className="ka-btn ka-btn--primary"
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
              className={`ka-btn ${items.length > 0 ? 'ka-btn--secondary' : 'ka-btn--primary'}`}
            >
              <Icon name="plus" size={16} />
              {t('note.new')}
            </Link>
            <button
              type="button"
              aria-label={t('deck.share')}
              className="ka-btn ka-btn--secondary px-3 sm:px-5"
              onClick={() => setSharing(true)}
            >
              <Icon name="share" size={16} />
              {/* Icon only on phones, so all three actions fit in one row. */}
              <span className="hidden sm:inline">{t('deck.share')}</span>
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
          <nav aria-label={t('deck.tabs')} className="ka-tabs">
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
              {items.length === 0 && (
                <div className="ka-glass flex flex-col items-center gap-2 px-5 py-6 text-center">
                  <Mascot mood="curious" size={120} label={t('aeffchen.curious')} />
                  <p>{t('note.empty')}</p>
                  <p className="text-sm text-muted">{t('note.emptyHint')}</p>
                </div>
              )}
              {items.length > 1 && (
                <button
                  type="button"
                  aria-pressed={sorting}
                  onClick={() => setSorting((v) => !v)}
                  className="ka-link ka-btn-text self-end"
                >
                  {t(sorting ? 'note.sortDone' : 'note.sort')}
                </button>
              )}
              {items.length > 0 && (
                <NoteList
                  items={items}
                  deckId={deckId}
                  names={data.names}
                  sorting={sorting}
                  onMove={(id, index) => void moveNote(id, index)}
                  onDelete={setDeleting}
                />
              )}
              <LinkedFrom deckId={deckId} />
            </>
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
