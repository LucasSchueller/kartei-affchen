import { useEffect, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Id } from '@kartei/core';

export interface NoteOptionsProps {
  noteId: Id;
  /** Deck whose list is open; the editor returns to it. */
  deckId: Id;
  name: string;
  first: boolean;
  last: boolean;
  /** There is another deck to move to. */
  canChangeDeck: boolean;
  onMove: (by: -1 | 1) => void;
  onChangeDeck: () => void;
  onDelete: () => void;
}

/** Everything that can be done with a card of the list, built like the options of a deck. */
export function NoteOptions({
  noteId,
  deckId,
  name,
  first,
  last,
  canChangeDeck,
  onMove,
  onChangeDeck,
  onDelete,
}: NoteOptionsProps) {
  const { t } = useTranslation();
  const panel = useRef<HTMLDivElement>(null);
  // Opened near the bottom, it would lie below the fold or behind the tab bar.
  // In braces: newer Chromium returns a promise here, which React would take for a cleanup.
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div
      ref={panel}
      role="group"
      aria-label={t('note.options.label', { name })}
      className="ka-actions scroll-mb-28"
    >
      <Link
        to="/notes/$noteId"
        params={{ noteId }}
        search={{ stapel: deckId }}
        className="ka-action"
      >
        <Icon name="edit" size={20} />
        {t('note.edit')}
      </Link>
      <div
        role="group"
        aria-label={t('note.options.move')}
        className="ka-action-moves ka-action-moves--3"
      >
        <button
          type="button"
          disabled={first}
          onClick={() => onMove(-1)}
          className="ka-action-move"
        >
          <Icon name="up" size={20} />
          {t('deck.options.up')}
        </button>
        <button type="button" disabled={last} onClick={() => onMove(1)} className="ka-action-move">
          <Icon name="down" size={20} />
          {t('deck.options.down')}
        </button>
        <button
          type="button"
          disabled={!canChangeDeck}
          onClick={onChangeDeck}
          className="ka-action-move"
        >
          <Icon name="stacks" size={20} />
          {t('note.options.changeDeck')}
        </button>
      </div>
      <button type="button" className="ka-action ka-action--danger" onClick={onDelete}>
        <Icon name="trash" size={20} />
        {t('note.options.delete')}
      </button>
    </div>
  );
}
