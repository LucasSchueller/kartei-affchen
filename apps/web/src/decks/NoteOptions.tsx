import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Id } from '@kartei/core';
import { TagList } from '../notes/TagList';

export interface NoteOptionsProps {
  noteId: Id;
  /** Deck whose list is open; the editor returns to it. */
  deckId: Id;
  name: string;
  first: boolean;
  last: boolean;
  /** There is another deck to move to. */
  canChangeDeck: boolean;
  /** Whether the list includes the cards of sub-decks; viewing goes through the same list. */
  withChildren: boolean;
  tags: readonly string[];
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
  withChildren,
  tags,
  onMove,
  onChangeDeck,
  onDelete,
}: NoteOptionsProps) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('note.options.label', { name })} className="ka-actions">
      <TagList tags={tags} className="px-2 pt-1 pb-2" />
      <Link
        to="/decks/$deckId/ansehen"
        params={{ deckId }}
        search={{ karte: noteId, ...(withChildren ? {} : { nur: 'stapel' }) }}
        className="ka-action"
      >
        <Icon name="eye" size={20} />
        {t('note.options.view')}
      </Link>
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
