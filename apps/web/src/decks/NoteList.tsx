import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Id, Note } from '@kartei/core';
import { Icon } from '@kartei/ui';
import { CardTypeLabel } from '../card-types/CardTypeLabel';
import { Unfold } from '../a11y/Unfold';
import { noteList } from '../study/noteList';
import { NoteOptions } from './NoteOptions';

export interface NoteItem {
  note: Note;
  /** undefined: unknown card type or unreadable fields. */
  summary: string | undefined;
  cardCount: number;
  /** At least one card of the note is marked. */
  marked: boolean;
  /** At least one card is not suspended. */
  canStudy: boolean;
  firstCardId: Id | undefined;
  position: string;
}

export interface NoteListProps {
  items: readonly NoteItem[];
  deckId: Id;
  names: ReadonlyMap<Id, string>;
  /** Whether the list includes the cards of sub-decks; viewing cards goes through the same list. */
  withChildren: boolean;
  /** There is another deck a card can move to. */
  canChangeDeck: boolean;
  /** Cards of an archived deck are never studied. */
  canStudy: boolean;
  /** Sorting mode shows the handle and the arrows instead of the options. */
  sorting: boolean;
  /** `index` is the target index in the resulting list. */
  onMove: (id: Id, index: number) => void;
  onChangeDeck: (note: Note) => void;
  onDelete: (note: Note) => void;
}

const buttonClass = 'ka-btn ka-btn--quiet ka-btn--icon';

export function NoteList(props: NoteListProps) {
  const { t } = useTranslation();
  const { items, onMove } = props;
  // One at a time, so the list stays short.
  const [openId, setOpenId] = useState<Id | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: unknown) => {
    const item = items.find((i) => i.note.id === id);
    return item ? label(item) : '';
  };
  function label(item: NoteItem): string {
    return item.summary === undefined
      ? t('note.unknownType', { type: item.note.type })
      : item.summary || t('note.noSummary');
  }
  function dragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const index = items.findIndex((i) => i.note.id === over.id);
    if (index >= 0) onMove(String(active.id), index);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={dragEnd}
      accessibility={{
        screenReaderInstructions: { draggable: t('note.dnd.instructions') },
        announcements: {
          onDragStart: ({ active }) => t('note.dnd.start', { name: nameOf(active.id) }),
          onDragOver: ({ active, over }) =>
            over
              ? t('note.dnd.over', { name: nameOf(active.id), target: nameOf(over.id) })
              : undefined,
          onDragEnd: ({ active }) => t('note.dnd.end', { name: nameOf(active.id) }),
          onDragCancel: ({ active }) => t('note.dnd.cancel', { name: nameOf(active.id) }),
        },
      }}
    >
      <SortableContext items={items.map((i) => i.note.id)} strategy={verticalListSortingStrategy}>
        <ul data-testid="note-list" className="ka-card ka-list">
          {items.map((item, index) => (
            <NoteRow
              key={item.note.id}
              item={item}
              index={index}
              last={index === items.length - 1}
              label={label(item)}
              open={!props.sorting && item.note.id === openId}
              onToggle={() => setOpenId((id) => (id === item.note.id ? null : item.note.id))}
              {...props}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function NoteRow({
  item,
  index,
  last,
  label,
  open,
  onToggle,
  deckId,
  names,
  withChildren,
  canChangeDeck,
  canStudy,
  sorting,
  onMove,
  onChangeDeck,
  onDelete,
}: NoteListProps & {
  item: NoteItem;
  index: number;
  last: boolean;
  label: string;
  /** The options of this card are shown. */
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { note } = item;
  const toggle = useRef<HTMLButtonElement>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({ id: note.id });
  return (
    <li
      ref={setNodeRef}
      data-note-id={note.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="ka-open-row ka-line px-4"
    >
      {sorting && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={`${buttonClass} cursor-grab touch-none`}
          aria-label={t('note.drag', { name: label })}
          {...attributes}
          {...listeners}
        >
          <Icon name="grip" />
        </button>
      )}
      <CardTypeLabel typeId={note.type} iconOnly />
      <div className="flex min-w-0 flex-1 flex-col">
        {sorting ? (
          <span className="font-medium break-words">{label}</span>
        ) : (
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-label={t('note.options.open', { name: label })}
            onClick={(e) => {
              // Safari does not focus a clicked button, and the space bar would scroll instead.
              e.currentTarget.focus();
              onToggle();
            }}
            data-nav-item=""
            className="ka-open-row__link text-left font-medium break-words"
          >
            {label}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted empty:hidden">
          {note.deckId !== deckId && <span>{names.get(note.deckId) ?? ''}</span>}
          {/* Core is the normal case, so only the other tier is named. */}
          {note.tier === 'vertiefung' && <span>{t('note.tierVertiefung')}</span>}
          {item.cardCount !== 1 && <span>{t('note.cardCount', { count: item.cardCount })}</span>}
          {item.marked && (
            <span className="ka-pill gap-1">
              <Icon name="flag" size={16} />
              {t('mark.marked')}
            </span>
          )}
        </div>
      </div>
      {sorting && (
        <>
          <button
            type="button"
            className={buttonClass}
            disabled={index === 0}
            aria-label={t('note.moveUp', { name: label })}
            onClick={() => onMove(note.id, index - 1)}
          >
            <Icon name="up" />
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={last}
            aria-label={t('note.moveDown', { name: label })}
            onClick={() => onMove(note.id, index + 1)}
          >
            <Icon name="down" />
          </button>
        </>
      )}
      {!sorting && canStudy && item.canStudy && (
        <Link
          to="/study/$deckId"
          params={{ deckId }}
          search={{ list: noteList(note.id) }}
          aria-label={t('study.startDeck', { name: label })}
          title={t('note.study')}
          className={`${buttonClass} text-[var(--ka-primary)]`}
        >
          <Icon name="play" />
        </Link>
      )}
      <Unfold
        open={open}
        onSpace={() => {
          onToggle();
          toggle.current?.focus();
        }}
      >
        <NoteOptions
          noteId={note.id}
          deckId={deckId}
          name={label}
          first={index === 0}
          last={last}
          canChangeDeck={canChangeDeck}
          withChildren={withChildren}
          tags={note.tags}
          onMove={(by) => onMove(note.id, index + by)}
          onChangeDeck={() => onChangeDeck(note)}
          onDelete={() => onDelete(note)}
        />
      </Unfold>
    </li>
  );
}
