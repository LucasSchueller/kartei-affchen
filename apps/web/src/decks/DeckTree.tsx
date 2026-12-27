import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, deckStyleVars, type IconName } from '@kartei/ui';
import { DeckIcon } from '../icons/DeckIcon';
import { Link } from '@tanstack/react-router';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DeckTreeNode, Id } from '@kartei/core';
import {
  flattenTree,
  projectDrag,
  withoutDescendants,
  type FlatItem,
  type KeyboardMove,
  type MovePlan,
} from '@kartei/core';

export const INDENT_WIDTH = 24;

export interface DeckTreeProps {
  roots: readonly DeckTreeNode[];
  /** Move by plan; the caller computes the position and writes it. */
  onMove: (id: Id, plan: MovePlan) => void;
  onKeyboardMove: (id: Id, action: KeyboardMove) => void;
  canKeyboardMove: (id: Id, action: KeyboardMove) => boolean;
  onAddChild: (id: Id) => void;
  onEdit: (id: Id) => void;
  onDelete: (id: Id) => void;
  /** Edit mode shows handle, move, add, edit and delete controls; otherwise only learning. */
  editMode: boolean;
  /** Due and new cards per deck (subtree); hidden while missing. */
  counts?: ReadonlyMap<Id, { due: number; new: number }>;
}

const buttonClass = 'ka-btn ka-btn--secondary ka-btn--compact ka-btn--icon';

export function DeckTree(props: DeckTreeProps) {
  const { t } = useTranslation();
  const { roots, onMove } = props;
  const [activeId, setActiveId] = useState<Id | null>(null);
  const [overId, setOverId] = useState<Id | null>(null);
  const [offsetX, setOffsetX] = useState(0);

  const flat = useMemo(() => flattenTree(roots), [roots]);
  const items = useMemo(
    () => (activeId ? withoutDescendants(flat, activeId) : flat),
    [flat, activeId],
  );
  const projected =
    activeId && overId ? projectDrag(items, activeId, overId, offsetX, INDENT_WIDTH) : null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const nameOf = (id: unknown) => flat.find((i) => i.id === id)?.deck.name ?? '';

  function reset() {
    setActiveId(null);
    setOverId(null);
    setOffsetX(0);
  }
  function dragStart({ active }: DragStartEvent) {
    setActiveId(String(active.id));
    setOverId(String(active.id));
  }
  function dragMove({ delta }: DragMoveEvent) {
    setOffsetX(delta.x);
  }
  function dragOver({ over }: DragOverEvent) {
    setOverId(over ? String(over.id) : null);
  }
  function dragEnd({ active, over }: DragEndEvent) {
    const plan = over
      ? projectDrag(items, String(active.id), String(over.id), offsetX, INDENT_WIDTH)
      : null;
    reset();
    if (plan) onMove(String(active.id), { parentId: plan.parentId, index: plan.index });
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={dragStart}
      onDragMove={dragMove}
      onDragOver={dragOver}
      onDragEnd={dragEnd}
      onDragCancel={reset}
      accessibility={{
        screenReaderInstructions: { draggable: t('deck.dnd.instructions') },
        announcements: {
          onDragStart: ({ active }) => t('deck.dnd.start', { name: nameOf(active.id) }),
          onDragOver: ({ active, over }) =>
            over
              ? t('deck.dnd.over', { name: nameOf(active.id), target: nameOf(over.id) })
              : undefined,
          onDragEnd: ({ active }) => t('deck.dnd.end', { name: nameOf(active.id) }),
          onDragCancel: ({ active }) => t('deck.dnd.cancel', { name: nameOf(active.id) }),
        },
      }}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col gap-3" data-testid="deck-tree">
          {items.map((item) => (
            <DeckRow
              key={item.id}
              item={item}
              depth={item.id === activeId && projected ? projected.depth : item.depth}
              {...props}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

interface DeckRowProps extends DeckTreeProps {
  item: FlatItem;
  depth: number;
}

function DeckRow({
  item,
  depth,
  editMode,
  onKeyboardMove,
  canKeyboardMove,
  onAddChild,
  onEdit,
  onDelete,
  counts,
}: DeckRowProps) {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });
  const { deck } = item;
  const name = deck.name;
  const count = counts?.get(item.id);
  function move(action: KeyboardMove, icon: IconName, label: string) {
    return (
      <button
        type="button"
        className={buttonClass}
        disabled={!canKeyboardMove(item.id, action)}
        aria-label={t(label, { name })}
        onClick={() => onKeyboardMove(item.id, action)}
      >
        <Icon name={icon} />
      </button>
    );
  }

  return (
    <li
      ref={setNodeRef}
      data-depth={depth}
      data-deck-id={item.id}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        marginLeft: depth * INDENT_WIDTH,
        opacity: isDragging ? 0.6 : 1,
      }}
      className="ka-card flex flex-wrap items-center gap-4 px-4 py-4"
    >
      {editMode && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={`${buttonClass} cursor-grab touch-none`}
          aria-label={t('deck.drag', { name })}
          {...attributes}
          {...listeners}
        >
          <Icon name="grip" />
        </button>
      )}
      <span
        aria-hidden="true"
        className={`ka-deck-dot flex size-10 items-center justify-center ${deck.color ? 'text-[var(--ka-on-primary)]' : 'text-secondary'}`}
        style={deck.color ? deckStyleVars(deck.color) : undefined}
      >
        <DeckIcon value={deck.icon} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          to="/decks/$deckId"
          params={{ deckId: item.id }}
          className="truncate font-medium hover:underline"
        >
          {name}
        </Link>
        <span className="sr-only">{t('deck.level', { level: depth + 1 })}</span>
        {count && (
          <span className="text-sm text-muted" data-testid="deck-counts">
            {t('study.counts', { due: count.due, new: count.new })}
          </span>
        )}
      </div>
      {!editMode && (
        <Link
          to="/study/$deckId"
          params={{ deckId: item.id }}
          className="ka-btn ka-btn--glass ka-btn--icon"
          aria-label={t('study.startDeck', { name })}
        >
          <Icon name="play" />
        </Link>
      )}
      {editMode && (
        <div className="flex basis-full flex-wrap gap-2">
          {move('up', 'up', 'deck.moveUp')}
          {move('down', 'down', 'deck.moveDown')}
          {move('outdent', 'outdent', 'deck.outdent')}
          {move('indent', 'indent', 'deck.indent')}
          <button
            type="button"
            className={buttonClass}
            aria-label={t('deck.addChild', { name })}
            onClick={() => onAddChild(item.id)}
          >
            <Icon name="plus" />
          </button>
          <button
            type="button"
            className={buttonClass}
            aria-label={t('deck.edit', { name })}
            onClick={() => onEdit(item.id)}
          >
            <Icon name="edit" />
          </button>
          <button
            type="button"
            className={buttonClass}
            aria-label={t('deck.delete', { name })}
            onClick={() => onDelete(item.id)}
          >
            <Icon name="trash" />
          </button>
        </div>
      )}
    </li>
  );
}
