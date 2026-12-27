import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@kartei/ui';
import type { Id, KeyboardMove } from '@kartei/core';

const MOVES = [
  { action: 'up', icon: 'up' },
  { action: 'down', icon: 'down' },
  { action: 'outdent', icon: 'outdent' },
  { action: 'indent', icon: 'indent' },
] as const satisfies readonly { action: KeyboardMove; icon: IconName }[];

export interface DeckOptionsProps {
  deckId: Id;
  name: string;
  canMove: (action: KeyboardMove) => boolean;
  onMove: (action: KeyboardMove) => void;
  onEdit: () => void;
  onAddChild: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

/** Everything that can be done with a deck: most used first, what takes it away last. */
export function DeckOptions({
  deckId,
  name,
  canMove,
  onMove,
  onEdit,
  onAddChild,
  onArchive,
  onDelete,
}: DeckOptionsProps) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('deck.options.label', { name })} className="ka-actions">
      <Link to="/study/$deckId" params={{ deckId }} className="ka-action">
        <Icon name="play" size={20} />
        {t('study.start')}
      </Link>
      <button type="button" className="ka-action" onClick={onEdit}>
        <Icon name="edit" size={20} />
        {t('deck.options.edit')}
      </button>
      <Link
        to="/decks/$deckId"
        params={{ deckId }}
        search={{ tab: 'einstellungen' }}
        className="ka-action"
      >
        <Icon name="sliders" size={20} />
        {t('deck.tabSettings')}
      </Link>
      <button type="button" className="ka-action" onClick={onAddChild}>
        <Icon name="plus" size={20} />
        {t('deck.options.addChild')}
      </button>
      <div role="group" aria-label={t('deck.options.move')} className="ka-action-moves">
        {MOVES.map(({ action, icon }) => (
          <button
            key={action}
            type="button"
            disabled={!canMove(action)}
            onClick={() => onMove(action)}
            className="ka-action-move"
          >
            <Icon name={icon} size={20} />
            {t(`deck.options.${action}`)}
          </button>
        ))}
      </div>
      <button type="button" className="ka-action" onClick={onArchive}>
        <Icon name="archive" size={20} />
        <span className="flex min-w-0 flex-col">
          {t('deck.archive.action')}
          <span className="text-sm text-muted">{t('deck.archive.hint')}</span>
        </span>
      </button>
      <button type="button" className="ka-action ka-action--danger" onClick={onDelete}>
        <Icon name="trash" size={20} />
        {t('deck.options.delete')}
      </button>
    </div>
  );
}
