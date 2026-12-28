import { useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Icon, deckStyleVars } from '@kartei/ui';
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
import type { DeckOverview } from '@kartei/session';
import {
  flattenTree,
  projectDrag,
  withoutDescendants,
  type FlatItem,
  type KeyboardMove,
  type MovePlan,
} from '@kartei/core';
import { Unfold } from '../a11y/Unfold';
import { DeckOptions } from './DeckOptions';
import { setDeckCollapsed, useCollapsedDecks } from './collapsed';

export const INDENT_WIDTH = 24;

export interface DeckTreeProps {
  roots: readonly DeckTreeNode[];
  /** Move by plan; the caller computes the position and writes it. */
  onMove: (id: Id, plan: MovePlan) => void;
  onKeyboardMove: (id: Id, action: KeyboardMove) => void;
  canKeyboardMove: (id: Id, action: KeyboardMove) => boolean;
  onAddChild: (id: Id) => void;
  onEdit: (id: Id) => void;
  onArchive: (id: Id) => void;
  onDelete: (id: Id) => void;
  /** Edit mode shows the handle and the options of each deck; otherwise only learning. */
  editMode: boolean;
  /** What is up per deck (subtree); hidden while missing. */
  counts?: ReadonlyMap<Id, DeckOverview>;
}

const buttonClass = 'ka-btn ka-btn--quiet ka-btn--icon';

/** Only what is up; a deck with nothing to do says so in one word. */
function dueText(t: TFunction, count: DeckOverview): string {
  const parts = [
    ...(count.due > 0 ? [t('study.countDue', { count: count.due })] : []),
    ...(count.new > 0 ? [t('study.countNew', { count: count.new })] : []),
  ];
  return parts.join(' · ') || t(count.total > 0 ? 'study.countDone' : 'study.countEmpty');
}

export function DeckTree(props: DeckTreeProps) {
  const { t } = useTranslation();
  const { roots, onMove } = props;
  const [activeId, setActiveId] = useState<Id | null>(null);
  const [overId, setOverId] = useState<Id | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  // One at a time, so the list stays short.
  const [openId, setOpenId] = useState<Id | null>(null);

  const flat = useMemo(() => flattenTree(roots), [roots]);
  const parentIds = useMemo(() => new Set(flat.map((i) => i.parentId)), [flat]);
  const collapsed = useCollapsedDecks();
  const visible = useMemo(
    () => [...collapsed].reduce<readonly FlatItem[]>(withoutDescendants, flat),
    [flat, collapsed],
  );
  const items = useMemo(
    () => (activeId ? withoutDescendants(visible, activeId) : visible),
    [visible, activeId],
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
    if (!plan) return;
    const { parentId } = plan;
    // The children of a collapsed deck are not in the list: drop behind them, not in front.
    const index =
      parentId !== null && collapsed.has(parentId)
        ? flat.filter((i) => i.parentId === parentId && i.id !== active.id).length
        : plan.index;
    onMove(String(active.id), { parentId, index });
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
        <ul className="ka-card ka-list" data-testid="deck-tree">
          {items.map((item, index) => (
            <DeckRow
              key={item.id}
              index={index}
              item={item}
              depth={item.id === activeId && projected ? projected.depth : item.depth}
              open={item.id === openId}
              expanded={parentIds.has(item.id) ? !collapsed.has(item.id) : undefined}
              foldable={items.some((i) => parentIds.has(i.id))}
              onToggle={() => setOpenId((id) => (id === item.id ? null : item.id))}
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
  /** Place in the list, for the staggered entrance. */
  index: number;
  depth: number;
  /** The options of this deck are shown. */
  open: boolean;
  /** Whether the sub-decks are shown; undefined without sub-decks. */
  expanded: boolean | undefined;
  /** Some deck of the list has sub-decks, so every row leaves room for the arrow. */
  foldable: boolean;
  onToggle: () => void;
}

function DeckRow({
  item,
  index,
  depth,
  open,
  expanded,
  foldable,
  onToggle,
  editMode,
  onKeyboardMove,
  canKeyboardMove,
  onAddChild,
  onEdit,
  onArchive,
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
  return (
    <li
      ref={setNodeRef}
      data-depth={depth}
      data-deck-id={item.id}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        paddingLeft: 16 + depth * INDENT_WIDTH,
        opacity: isDragging ? 0.6 : 1,
        ...({ '--ka-i': index } as CSSProperties),
      }}
      className="ka-open-row ka-list-in ka-line"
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
      {expanded !== undefined && (
        <button
          type="button"
          className="ka-btn ka-btn--quiet ka-btn--icon -mx-3"
          aria-expanded={expanded}
          aria-label={t('deck.subdecks', { name })}
          onClick={() => setDeckCollapsed(item.id, expanded)}
        >
          <Icon
            name="chevron"
            size={20}
            className={`transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`}
          />
        </button>
      )}
      {/* Keeps the symbols in line with those of decks that fold. */}
      {expanded === undefined && foldable && <span aria-hidden="true" className="w-5 flex-none" />}
      <span
        aria-hidden="true"
        className={`ka-deck-dot flex size-9 flex-none items-center justify-center ${deck.color ? 'text-[var(--ka-on-primary)]' : 'text-secondary'}`}
        style={deck.color ? deckStyleVars(deck.color) : undefined}
      >
        <DeckIcon value={deck.icon} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          to="/decks/$deckId"
          params={{ deckId: item.id }}
          data-nav-item=""
          className="ka-open-row__link truncate font-medium"
        >
          {name}
        </Link>
        <span className="sr-only">{t('deck.level', { level: depth + 1 })}</span>
        {count && (
          <span className="text-sm text-muted" data-testid="deck-counts">
            {count.session === undefined
              ? dueText(t, count)
              : t('study.countsSession', { count: count.session })}
          </span>
        )}
      </div>
      {!editMode && (
        <Link
          to="/study/$deckId"
          params={{ deckId: item.id }}
          data-shortcut="l"
          aria-keyshortcuts="L"
          className="ka-btn ka-btn--quiet ka-btn--icon text-[var(--ka-primary)]"
          aria-label={t('study.startDeck', { name })}
        >
          <Icon name="play" />
        </Link>
      )}
      {editMode && (
        <button
          type="button"
          className={buttonClass}
          aria-expanded={open}
          aria-label={t('deck.options.open', { name })}
          onClick={onToggle}
        >
          <Icon name="more" />
        </button>
      )}
      <Unfold open={editMode && open}>
        <DeckOptions
          deckId={item.id}
          name={name}
          canMove={(action) => canKeyboardMove(item.id, action)}
          onMove={(action) => onKeyboardMove(item.id, action)}
          onEdit={() => onEdit(item.id)}
          onAddChild={() => onAddChild(item.id)}
          onArchive={() => onArchive(item.id)}
          onDelete={() => onDelete(item.id)}
        />
      </Unfold>
    </li>
  );
}
