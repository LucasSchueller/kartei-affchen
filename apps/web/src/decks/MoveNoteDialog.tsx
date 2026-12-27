import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id } from '@kartei/core';
import { ModalScrim } from '../a11y/ModalScrim';

/** Asks for the deck a card moves to. */
export function MoveNoteDialog({
  name,
  decks,
  busy,
  notice,
  onMove,
  onCancel,
}: {
  name: string;
  /** Possible targets with their full path. */
  decks: ReadonlyArray<{ id: Id; path: string }>;
  busy: boolean;
  /** Why moving failed. */
  notice?: ReactNode;
  onMove: (deckId: Id) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    if (target) onMove(target);
  }
  return (
    <ModalScrim onClose={onCancel}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-move-title"
        onSubmit={submit}
        className="ka-dialog"
      >
        <h3 id="note-move-title" className="text-lg font-semibold">
          {t('note.move.title')}
        </h3>
        <p className="line-clamp-3 text-secondary">{name}</p>
        <label className="flex flex-col gap-1">
          {t('note.move.target')}
          <select value={target} onChange={(e) => setTarget(e.target.value)} className="ka-input">
            <option value="">{t('browser.chooseDeck')}</option>
            {decks.map((deck) => (
              <option key={deck.id} value={deck.id}>
                {deck.path}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-muted">{t('note.move.hint')}</p>
        {notice}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={!target || busy} className="ka-btn ka-btn--primary">
            {t('note.move.confirm')}
          </button>
        </div>
      </form>
    </ModalScrim>
  );
}
