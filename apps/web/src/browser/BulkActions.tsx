import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Card, Id, KarteiStore } from '@kartei/core';
import type { DayOptions } from '@kartei/scheduler';
import {
  addTags,
  buryUntilTomorrow,
  deleteNotes,
  moveNotes,
  removeTags,
  resetCards,
  setMarked,
  setReviewNeeded,
  setSuspended,
  type ActionResult,
} from './actions';
import { ConfirmDialog } from './ConfirmDialog';

export type Unit = 'cards' | 'notes';

interface Props {
  store: KarteiStore;
  selected: readonly Card[];
  /** All live cards of the notes of the selection (deleting takes them all). */
  noteCardCount: number;
  decks: ReadonlyArray<{ id: Id; path: string }>;
  day: DayOptions;
  busy: boolean;
  run: (unit: Unit, action: () => Promise<ActionResult>) => Promise<void>;
}

export function BulkActions({ store, selected, noteCardCount, decks, day, busy, run }: Props) {
  const { t } = useTranslation();
  const [deckId, setDeckId] = useState('');
  const [tagText, setTagText] = useState('');
  const [confirm, setConfirm] = useState<'reset' | 'delete' | null>(null);

  const cardIds = selected.map((c) => c.id);
  const noteIds = [...new Set(selected.map((c) => c.noteId))];
  const tags = tagText
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const target = decks.some((d) => d.id === deckId) ? deckId : '';

  const cardAction = (label: string, action: () => Promise<ActionResult>) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => void run('cards', action)}
      className="ka-btn ka-btn--secondary ka-btn--compact"
    >
      {t(`browser.action.${label}`)}
    </button>
  );

  function submitTags(event: FormEvent) {
    event.preventDefault();
    if (tags.length > 0) void run('notes', () => addTags(store, noteIds, tags));
  }

  return (
    <div
      role="group"
      aria-label={t('browser.actions')}
      className="ka-glass flex flex-col gap-3 p-4"
    >
      <p className="text-sm text-muted">{t('browser.noteHint')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          {t('browser.moveTarget')}
          <select value={target} onChange={(e) => setDeckId(e.target.value)} className="ka-input">
            <option value="">{t('browser.chooseDeck')}</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.path}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy || !target}
          onClick={() => void run('notes', () => moveNotes(store, noteIds, target))}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {t('browser.action.move')}
        </button>
      </div>
      <form onSubmit={submitTags} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          {t('browser.tags')}
          <input
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            className="ka-input"
          />
        </label>
        <button
          type="submit"
          disabled={busy || tags.length === 0}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {t('browser.action.addTag')}
        </button>
        <button
          type="button"
          disabled={busy || tags.length === 0}
          onClick={() => void run('notes', () => removeTags(store, noteIds, tags))}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {t('browser.action.removeTag')}
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {cardAction('suspend', () => setSuspended(store, cardIds, true))}
        {cardAction('resume', () => setSuspended(store, cardIds, false))}
        {cardAction('bury', () => buryUntilTomorrow(store, cardIds, new Date(), day))}
        {cardAction('mark', () => setMarked(store, cardIds, true))}
        {cardAction('unmark', () => setMarked(store, cardIds, false))}
        {cardAction('flag', () => setReviewNeeded(store, cardIds, true))}
        {cardAction('unflag', () => setReviewNeeded(store, cardIds, false))}
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirm('reset')}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {t('browser.action.reset')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirm('delete')}
          className="ka-btn ka-btn--danger ka-btn--compact"
        >
          {t('browser.action.delete')}
        </button>
      </div>
      {confirm === 'reset' && (
        <ConfirmDialog
          title={t('browser.confirm.resetTitle', { count: cardIds.length })}
          body={t('browser.confirm.resetBody')}
          confirm={t('browser.confirm.reset')}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            void run('cards', () => resetCards(store, cardIds, new Date(), day));
          }}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmDialog
          title={t('browser.confirm.deleteTitle', { count: noteIds.length })}
          body={t('browser.confirm.deleteBody', { count: noteCardCount })}
          confirm={t('browser.confirm.delete')}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null);
            void run('notes', () => deleteNotes(store, noteIds));
          }}
        />
      )}
    </div>
  );
}
