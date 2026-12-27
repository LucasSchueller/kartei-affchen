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

export interface NoteItem {
  note: Note;
  /** undefined: unknown card type or unreadable fields. */
  summary: string | undefined;
  cardCount: number;
  /** At least one card of the note is marked. */
  marked: boolean;
  firstCardId: Id | undefined;
  position: string;
}

export interface NoteListProps {
  items: readonly NoteItem[];
  deckId: Id;
  names: ReadonlyMap<Id, string>;
  /** Sorting mode shows the handle and the arrows instead of deleting. */
  sorting: boolean;
  /** `index` is the target index in the resulting list. */
  onMove: (id: Id, index: number) => void;
  onDelete: (note: Note) => void;
}

const buttonClass = 'ka-btn ka-btn--secondary ka-btn--icon';

export function NoteList(props: NoteListProps) {
  const { t } = useTranslation();
  const { items, onMove } = props;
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
        <ul data-testid="note-list" className="flex flex-col gap-2">
          {items.map((item, index) => (
            <NoteRow
              key={item.note.id}
              item={item}
              index={index}
              last={index === items.length - 1}
              label={label(item)}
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
  deckId,
  names,
  sorting,
  onMove,
  onDelete,
}: NoteListProps & { item: NoteItem; index: number; last: boolean; label: string }) {
  const { t } = useTranslation();
  const { note } = item;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({ id: note.id });
  return (
    <li
      ref={setNodeRef}
      data-note-id={note.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="ka-card flex flex-wrap items-center gap-3 px-4 py-3"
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
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Link
          to="/notes/$noteId"
          params={{ noteId: note.id }}
          className="font-medium break-words hover:underline"
        >
          {label}
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          {note.deckId !== deckId && <span>{names.get(note.deckId) ?? ''}</span>}
          <span>{t('note.tierLabel', { tier: t(`note.tier_${note.tier}`) })}</span>
          <span>{t('note.cardCount', { count: item.cardCount })}</span>
          {item.marked && (
            <span className="ka-pill gap-1">
              <Icon name="flag" size={16} />
              {t('mark.marked')}
            </span>
          )}
          {note.tags.map((tag) => (
            <span key={tag} className="ka-pill">
              {tag}
            </span>
          ))}
        </div>
      </div>
      {sorting ? (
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
      ) : (
        <button
          type="button"
          onClick={() => onDelete(note)}
          aria-label={t('note.delete', { name: item.summary ?? note.type })}
          className="ka-btn ka-btn--icon ka-btn--glass text-danger"
        >
          <Icon name="trash" />
        </button>
      )}
    </li>
  );
}
