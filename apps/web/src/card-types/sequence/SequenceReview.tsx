import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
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
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  orderSteps,
  sequenceType,
  wrongPositions,
  type SequenceFields,
  type SequenceStep,
} from '@kartei/card-types';
import { createRng } from '@kartei/session';
import { Icon } from '@kartei/ui';
import { Markdown } from '../free-text/shared';
import { AnswerPanel } from '../shared/AnswerPanel';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import type { ReviewProps } from '../types';

const base = 'cardTypes.sequence';
type Resolve = ReviewProps<unknown>['resolveMedia'];

function Arrow() {
  return (
    <span
      aria-hidden="true"
      className="flex justify-center text-muted"
      data-testid="sequence-arrow"
    >
      <Icon name="arrowDown" size={24} />
    </span>
  );
}

interface RowProps {
  step: SequenceStep;
  position: number;
  count: number;
  arrows: boolean;
  onMove: (by: -1 | 1) => void;
  resolveMedia: Resolve;
}

function SortableRow({ step, position, count, arrows, onMove, resolveMedia }: RowProps) {
  const { t } = useTranslation();
  // No transition: nothing animates while a card is open (docs/design.md).
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } =
    useSortable({ id: step.id, transition: null });
  const n = position + 1;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), zIndex: isDragging ? 1 : undefined }}
      className="relative flex flex-col gap-2"
    >
      <div
        data-testid="sequence-step"
        className="flex items-center gap-2 rounded-[var(--ka-radius-m)] border-2 border-line bg-[var(--ka-surface-solid)] p-2"
      >
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="ka-btn ka-btn--secondary ka-btn--icon cursor-grab touch-none"
          {...attributes}
          {...listeners}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          onKeyDown={(e) => {
            if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
              e.preventDefault();
              const handle = e.currentTarget;
              // Moving the row in the document drops its focus.
              flushSync(() => onMove(e.key === 'ArrowUp' ? -1 : 1));
              handle.focus();
            } else listeners?.['onKeyDown']?.(e);
          }}
          aria-label={t(`${base}.drag`, { n })}
        >
          <Icon name="grip" size={16} />
        </button>
        <div className="min-w-0 flex-1 text-lg">
          <Markdown source={step.text} resolveMedia={resolveMedia} />
        </div>
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--icon"
          aria-label={t(`${base}.up`, { n })}
          disabled={position === 0}
          onClick={() => onMove(-1)}
        >
          <Icon name="up" size={16} />
        </button>
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--icon"
          aria-label={t(`${base}.down`, { n })}
          disabled={position === count - 1}
          onClick={() => onMove(1)}
        >
          <Icon name="down" size={16} />
        </button>
      </div>
      {arrows && position < count - 1 && <Arrow />}
    </li>
  );
}

function SequenceReviewInner({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<SequenceFields>) {
  const { t } = useTranslation();
  // One seed per display: the offered order stays stable across re-renders.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [order, setOrder] = useState<readonly string[]>(() =>
    orderSteps(fields, createRng(seed)).map((s) => s.id),
  );
  const byId = useMemo(() => new Map(fields.steps.map((s) => [s.id, s])), [fields]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useRevealSignal(revealSignal, () => {
    if (revealed) return;
    const response = { order: [...order] };
    const result = sequenceType.grade?.(fields, card, response);
    onReveal({ suggested: result?.suggested ?? 'fail', response });
  });

  function move(from: number, to: number) {
    if (to >= 0 && to < order.length) setOrder(arrayMove([...order], from, to));
  }
  function dragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    move(order.indexOf(String(active.id)), order.indexOf(String(over.id)));
  }
  const position = (id: unknown) => order.indexOf(String(id)) + 1;

  const wrong = revealed ? (wrongPositions(fields, order) ?? []) : [];
  const steps = order.flatMap((id) => byId.get(id) ?? []);

  return (
    <div className="flex flex-col gap-4" data-testid="sequence-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      {!revealed ? (
        <>
          <p className="text-sm text-muted">{t(`${base}.hint`)}</p>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={dragEnd}
            accessibility={{
              screenReaderInstructions: { draggable: t(`${base}.dnd.instructions`) },
              announcements: {
                onDragStart: ({ active }) => t(`${base}.dnd.start`, { n: position(active.id) }),
                onDragOver: ({ over }) =>
                  over ? t(`${base}.dnd.over`, { n: position(over.id) }) : undefined,
                onDragEnd: ({ over }) =>
                  over ? t(`${base}.dnd.end`, { n: position(over.id) }) : undefined,
                onDragCancel: () => t(`${base}.dnd.cancel`),
              },
            }}
          >
            <SortableContext items={[...order]} strategy={verticalListSortingStrategy}>
              <ol aria-label={t(`${base}.yourOrder`)} className="flex flex-col gap-2">
                {steps.map((step, i) => (
                  <SortableRow
                    key={step.id}
                    step={step}
                    position={i}
                    count={steps.length}
                    arrows={fields.arrows}
                    onMove={(by) => move(i, i + by)}
                    resolveMedia={resolveMedia}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </>
      ) : (
        <>
          <ol aria-label={t(`${base}.yourOrder`)} className="flex flex-col gap-2">
            {steps.map((step, i) => {
              const bad = wrong.includes(i);
              return (
                <li key={step.id} className="flex flex-col gap-2">
                  <div
                    data-testid="sequence-answer"
                    data-state={bad ? 'wrong' : 'right'}
                    className={`flex items-center gap-2 rounded-[var(--ka-radius-m)] border-2 px-3 py-2 ${
                      bad ? 'border-danger bg-danger-soft' : 'border-success bg-success-soft'
                    }`}
                  >
                    <Icon name={bad ? 'circleX' : 'circleCheck'} size={16} />
                    <div className="min-w-0 flex-1 text-lg">
                      <Markdown source={step.text} resolveMedia={resolveMedia} />
                    </div>
                    <span className="sr-only">{t(bad ? `${base}.wrong` : `${base}.right`)}</span>
                  </div>
                  {fields.arrows && i < steps.length - 1 && <Arrow />}
                </li>
              );
            })}
          </ol>
          {wrong.length > 0 && (
            <AnswerPanel label={t(`${base}.solution`)} data-testid="sequence-solution">
              <ol aria-label={t(`${base}.solution`)} className="list-decimal pl-6">
                {fields.steps.map((step) => (
                  <li key={step.id}>
                    <Markdown source={step.text} resolveMedia={resolveMedia} />
                  </li>
                ))}
              </ol>
            </AnswerPanel>
          )}
        </>
      )}
    </div>
  );
}

/** Review view of the sequence card: sort the mixed steps; recommends, never rates. */
export function SequenceReview(props: ReviewProps<SequenceFields>) {
  return <SequenceReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
