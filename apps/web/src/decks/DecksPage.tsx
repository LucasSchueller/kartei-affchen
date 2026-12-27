import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  archivedDeckIds,
  buildDeckTree,
  type Deck,
  type DeckTreeNode,
  type Id,
} from '@kartei/core';
import { Icon } from '@kartei/ui';
import { ModalScrim } from '../a11y/ModalScrim';
import { Mascot } from '../theme/mascot';
import { useLive } from '../store/useLive';
import { useStore } from '../store/StoreProvider';
import { requestPersistenceOnce } from '../offline/persist';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { loadStudyContext, deckOverview } from '@kartei/session';
import { ProposalsHint } from '../connector/ProposalsHint';
import { useExamples } from '../data/examples';
import { BackupReminder } from '../data/BackupReminder';
import { ExampleUpdates } from '../data/ExampleUpdates';
import { TodayPlan } from '../planning/TodayPlan';
import { deckPatch } from './deckPatch';
import { DeckEditor, type DeckEditorValue } from './DeckEditor';
import { Lookups } from './Lookups';
import { DeckTree } from './DeckTree';
import { setDeckCollapsed } from './collapsed';
import { Greeting } from './Greeting';
import {
  isNoopMove,
  planKeyboardMove,
  positionForPlan,
  type KeyboardMove,
  type MovePlan,
} from '@kartei/core';
import { usePageTitle } from '../pageTitle';

function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return minute;
}

/** New cards count too: "nothing due" would hide that there is something to learn. */
function todayText(t: TFunction, today: { due: number; new: number }): string {
  if (today.due > 0) {
    const due = t('deck.dueToday', { count: today.due });
    return today.new > 0 ? t('deck.dueAndNew', { due, new: today.new }) : due;
  }
  return today.new > 0 ? t('deck.newWaiting', { count: today.new }) : t('deck.dueNone');
}

const NO_DECKS: readonly Deck[] = [];

/** The tree without archived decks and everything below them. */
function withoutArchived(nodes: readonly DeckTreeNode[]): DeckTreeNode[] {
  return nodes
    .filter((n) => !n.deck.archived)
    .map((n) => ({ ...n, children: withoutArchived(n.children) }));
}

type Dialog =
  { kind: 'create'; parentId: Id | null } | { kind: 'edit'; id: Id } | { kind: 'delete'; id: Id };

export function DecksPage() {
  const { t } = useTranslation();
  usePageTitle(t('nav.decks'));
  const store = useStore();
  const live = useLive((s) => s.decks.list(), [], { critical: true });
  // `live` re-runs the query after writes (cards, logs, decks). Passing time alone changes
  // what is due (learning steps, day change), so the query also re-runs every minute.
  const minute = useMinute();
  const examples = useExamples();
  const counts = useLive(async (s) => deckOverview(await loadStudyContext(s, new Date())), [], {
    refresh: minute,
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { error, run, runOnce, busy, clear } = useAction('decks');
  const [editMode, setEditMode] = useState(false);

  const decks = useMemo(() => (live.status === 'ready' ? live.value : NO_DECKS), [live]);
  const roots = useMemo(() => withoutArchived(buildDeckTree(decks)), [decks]);
  // The decks that were archived themselves; their sub-decks come back with them.
  const archived = useMemo(() => {
    const hidden = archivedDeckIds(decks);
    return decks
      .filter((d) => d.archived && !(d.parentId && hidden.has(d.parentId)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [decks]);
  const today = useMemo(() => {
    const sum = { due: 0, new: 0 };
    if (counts.status !== 'ready') return sum;
    for (const root of roots) {
      const c = counts.value.get(root.deck.id);
      sum.due += c?.due ?? 0;
      sum.new += c?.new ?? 0;
    }
    return sum;
  }, [counts, roots]);
  const byId = useMemo(() => new Map(decks.map((d) => [d.id, d])), [decks]);

  function move(id: Id, plan: MovePlan) {
    if (isNoopMove(roots, id, plan)) return;
    const position = positionForPlan(roots, id, plan);
    // Never let the moved deck vanish inside a collapsed one.
    if (plan.parentId) setDeckCollapsed(plan.parentId, false);
    void run(() => store.decks.move(id, plan.parentId, position));
  }

  function openDialog(next: Dialog | null) {
    clear();
    setDialog(next);
  }

  /** The editor stays open until the deck is stored, so a failure never costs the input. */
  async function submit(value: DeckEditorValue) {
    const current = dialog;
    if (!current || current.kind === 'delete') return;
    let done: boolean;
    if (current.kind === 'create') {
      done = await runOnce(async () => {
        await store.decks.create({
          parentId: current.parentId,
          name: value.name,
          ...(value.color ? { color: value.color } : {}),
          ...(value.icon ? { icon: value.icon } : {}),
        });
        // The first data worth protecting exists: ask the browser not to evict it.
        void requestPersistenceOnce();
      });
      if (done && current.parentId) setDeckCollapsed(current.parentId, false);
    } else {
      const deck = byId.get(current.id);
      done = await runOnce(() => store.decks.update(current.id, deckPatch(deck, value)));
    }
    // Another dialog may have been opened meanwhile.
    if (done) setDialog((d) => (d === current ? null : d));
  }

  const editing = dialog?.kind === 'edit' ? byId.get(dialog.id) : undefined;
  const deleting = dialog?.kind === 'delete' ? byId.get(dialog.id) : undefined;

  // Shown where the user looks: in the open editor, otherwise above the list.
  const editorOpen = dialog?.kind === 'create' || editing !== undefined;

  return (
    <section className="flex flex-col gap-8">
      <Greeting due={counts.status === 'ready' ? todayText(t, today) : null} minute={minute} />
      <BackupReminder />
      <ExampleUpdates examples={examples} decks={decks} />
      <ProposalsHint />
      <TodayPlan />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl font-semibold">{t('deck.title')}</h3>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 whitespace-nowrap">
          {roots.length > 0 && (
            <Link to="/karten" className="ka-link ka-btn-text inline-flex items-center">
              {t('browser.open')}
            </Link>
          )}
          {roots.length > 0 && (
            <button
              type="button"
              aria-pressed={editMode}
              onClick={() => setEditMode((v) => !v)}
              className="ka-link ka-btn-text"
            >
              {editMode ? t('deck.editDone') : t('deck.editMode')}
            </button>
          )}
          <button
            type="button"
            onClick={() => openDialog({ kind: 'create', parentId: null })}
            data-shortcut="n"
            aria-keyshortcuts="N"
            className={`ka-btn ka-btn--compact ${roots.length > 0 ? 'ka-btn--primary' : 'ka-btn--secondary'}`}
          >
            <Icon name="plus" size={16} />
            {t('deck.new')}
          </button>
        </div>
      </div>
      {!editorOpen && <ActionErrorNotice error={error} lead={t('deck.error')} />}
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {live.status === 'ready' && roots.length === 0 && archived.length === 0 && (
        <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
          <Mascot mood="curious" size={150} label={t('aeffchen.curious')} />
          <p className="max-w-xs text-secondary">{t('app.subtitle')}</p>
          <p className="max-w-xs">{t('deck.empty')}</p>
          <p className="max-w-xs text-sm text-muted">{t('deck.emptyHint')}</p>
          <button
            type="button"
            onClick={() => setDialog({ kind: 'create', parentId: null })}
            className="ka-btn ka-btn--primary"
          >
            {t('deck.startFirst')}
          </button>
          <Link to="/daten" className="ka-link">
            {t(examples.length > 0 ? 'deck.importFirstOrExample' : 'deck.importFirst')}
          </Link>
        </div>
      )}
      {roots.length > 0 && (
        <DeckTree
          roots={roots}
          editMode={editMode}
          {...(counts.status === 'ready' ? { counts: counts.value } : {})}
          onMove={move}
          onKeyboardMove={(id: Id, action: KeyboardMove) => {
            const plan = planKeyboardMove(roots, id, action);
            if (plan) move(id, plan);
          }}
          canKeyboardMove={(id: Id, action: KeyboardMove) =>
            planKeyboardMove(roots, id, action) !== null
          }
          onAddChild={(id) => openDialog({ kind: 'create', parentId: id })}
          onEdit={(id) => openDialog({ kind: 'edit', id })}
          onArchive={(id) => void run(() => store.decks.update(id, { archived: true }))}
          onDelete={(id) => openDialog({ kind: 'delete', id })}
        />
      )}
      {archived.length > 0 && (
        <details>
          <summary className="cursor-pointer text-secondary">
            {t('deck.archive.section', { count: archived.length })}
          </summary>
          <ul className="mt-3 flex flex-col gap-3">
            {archived.map((deck) => (
              <li key={deck.id} className="ka-card flex items-center gap-4 px-4 py-3">
                <span className="min-w-0 flex-1 truncate">{deck.name}</span>
                <button
                  type="button"
                  aria-label={t('deck.archive.restoreNamed', { name: deck.name })}
                  onClick={() => {
                    void run(() => store.decks.update(deck.id, { archived: false }));
                    if (deck.parentId) setDeckCollapsed(deck.parentId, false);
                  }}
                  className="ka-btn ka-btn--secondary ka-btn--compact"
                >
                  {t('deck.archive.restore')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {live.status === 'ready' && <Lookups />}
      {dialog?.kind === 'create' && (
        <ModalScrim onClose={() => openDialog(null)}>
          <DeckEditor
            key="create"
            mode={dialog.parentId ? 'createChild' : 'create'}
            busy={busy}
            notice={<ActionErrorNotice error={error} lead={t('deck.error')} />}
            onSubmit={(value) => void submit(value)}
            onCancel={() => openDialog(null)}
          />
        </ModalScrim>
      )}
      {editing && (
        <ModalScrim onClose={() => openDialog(null)}>
          <DeckEditor
            key={editing.id}
            mode="edit"
            initial={{
              name: editing.name,
              color: editing.color,
              icon: editing.icon,
            }}
            busy={busy}
            notice={<ActionErrorNotice error={error} lead={t('deck.error')} />}
            onSubmit={(value) => void submit(value)}
            onCancel={() => openDialog(null)}
          />
        </ModalScrim>
      )}
      {deleting && (
        <ModalScrim onClose={() => openDialog(null)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="deck-delete-title"
            className="ka-dialog"
          >
            <h2 id="deck-delete-title" className="text-lg font-semibold">
              {t('deck.deleteTitle', { name: deleting.name })}
            </h2>
            <p>{t('deck.deleteBody')}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => openDialog(null)}
                className="ka-btn ka-btn--secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  openDialog(null);
                  void run(() => store.decks.softDelete(deleting.id));
                }}
                className="ka-btn ka-btn--danger"
              >
                {t('deck.deleteConfirm')}
              </button>
            </div>
          </div>
        </ModalScrim>
      )}
    </section>
  );
}
