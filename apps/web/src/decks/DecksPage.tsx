import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, type Deck, type Id } from '@kartei/core';
import { Icon } from '@kartei/ui';
import { Mascot } from '../theme/mascot';
import { useLive } from '../store/useLive';
import { useStore } from '../store/StoreProvider';
import { requestPersistenceOnce } from '../offline/persist';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { loadStudyContext, deckCounts } from '@kartei/session';
import { BackupReminder } from '../data/BackupReminder';
import { TodayPlan } from '../planning/TodayPlan';
import { DeckEditor, type DeckEditorValue } from './DeckEditor';
import { DeckTree } from './DeckTree';
import {
  isNoopMove,
  planKeyboardMove,
  positionForPlan,
  type KeyboardMove,
  type MovePlan,
} from '@kartei/core';

function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return minute;
}

const NO_DECKS: readonly Deck[] = [];

type Dialog =
  { kind: 'create'; parentId: Id | null } | { kind: 'edit'; id: Id } | { kind: 'delete'; id: Id };

export function DecksPage() {
  const { t } = useTranslation();
  const store = useStore();
  const live = useLive((s) => s.decks.list(), [], { critical: true });
  // `live` re-runs the query after writes (cards, logs, decks). Passing time alone changes
  // what is due (learning steps, day change), so the query also re-runs every minute.
  const minute = useMinute();
  const counts = useLive(async (s) => deckCounts(await loadStudyContext(s, new Date())), [], {
    refresh: minute,
  });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { error, run, runOnce, busy, clear } = useAction('decks');
  const [editMode, setEditMode] = useState(false);

  const decks = useMemo(() => (live.status === 'ready' ? live.value : NO_DECKS), [live]);
  const roots = useMemo(() => buildDeckTree(decks), [decks]);
  const dueToday = useMemo(
    () =>
      counts.status === 'ready'
        ? roots.reduce((sum, root) => sum + (counts.value.get(root.deck.id)?.due ?? 0), 0)
        : 0,
    [counts, roots],
  );
  const byId = useMemo(() => new Map(decks.map((d) => [d.id, d])), [decks]);

  function move(id: Id, plan: MovePlan) {
    if (isNoopMove(roots, id, plan)) return;
    const position = positionForPlan(roots, id, plan);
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
    } else {
      const deck = byId.get(current.id);
      // Cleared color/icon are removed by writing undefined over the stored value.
      done = await runOnce(() =>
        store.decks.update(current.id, {
          name: value.name,
          ...(value.color || deck?.color ? { color: value.color } : {}),
          ...(value.icon || deck?.icon ? { icon: value.icon } : {}),
        }),
      );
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
      <div className="flex items-center gap-3">
        <Mascot mood="joy" size={88} label={t('aeffchen.joy')} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-2xl font-semibold">{t('deck.greeting')}</h2>
          {counts.status === 'ready' && (
            <p className="text-secondary" data-testid="due-today">
              {dueToday === 0 ? t('deck.dueNone') : t('deck.dueToday', { count: dueToday })}
            </p>
          )}
        </div>
      </div>
      <BackupReminder />
      <TodayPlan />
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xl font-semibold">{t('deck.title')}</h3>
        <div className="flex items-center gap-4">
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
            className="ka-btn ka-btn--primary ka-btn--compact"
          >
            <Icon name="plus" size={16} />
            {t('deck.new')}
          </button>
        </div>
      </div>
      {!editorOpen && <ActionErrorNotice error={error} lead={t('deck.error')} />}
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {live.status === 'ready' && roots.length === 0 && (
        <div className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center">
          <Mascot mood="curious" size={150} label={t('aeffchen.curious')} />
          <p className="max-w-xs text-secondary">{t('app.subtitle')}</p>
          <p className="max-w-xs">{t('deck.empty')}</p>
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
          onDelete={(id) => openDialog({ kind: 'delete', id })}
        />
      )}
      {dialog?.kind === 'create' && (
        <DeckEditor
          key="create"
          mode={dialog.parentId ? 'createChild' : 'create'}
          busy={busy}
          notice={<ActionErrorNotice error={error} lead={t('deck.error')} />}
          onSubmit={(value) => void submit(value)}
          onCancel={() => openDialog(null)}
        />
      )}
      {editing && (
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
      )}
      {deleting && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="deck-delete-title"
          className="ka-dialog max-w-none"
        >
          <h2 id="deck-delete-title" className="text-lg font-semibold">
            {t('deck.deleteTitle', { name: deleting.name })}
          </h2>
          <p>{t('deck.deleteBody')}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setDialog(null)}
              className="ka-btn ka-btn--secondary"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDialog(null);
                void run(() => store.decks.softDelete(deleting.id));
              }}
              className="ka-btn ka-btn--danger"
            >
              {t('deck.deleteConfirm')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
