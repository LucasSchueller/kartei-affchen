import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { StudyEntry } from '@kartei/session';
import { CardTypeLabel } from '../card-types/CardTypeLabel';
import { CardStage } from './CardStage';
import { resolveCard } from './resolveCard';
import { useCardTap } from './useCardTap';

export interface CardViewerProps {
  entries: readonly StudyEntry[];
  index: number;
  onIndex: (index: number) => void;
  /** Buttons fixed at the bottom of the screen like while studying; otherwise below the card. */
  dock?: boolean;
  /** More that can be done with the shown card, next to "cover again". */
  actions?: (entry: StudyEntry) => ReactNode;
  /** Takes the place of "next card" once the last card is revealed. */
  end?: ReactNode;
  /** Show the links of the card; they lead away from the page. */
  showLinks?: boolean;
}

/**
 * Shows cards the way they look while studying, one by one. There is no rating and nothing is
 * saved, so the learning state stays as it is.
 */
export function CardViewer(props: CardViewerProps) {
  const { entries, index } = props;
  const [attempt, setAttempt] = useState(0);
  // The first card leaves the focus alone; later ones take it, so space reveals the new card.
  const moved = useRef(false);
  const entry = entries[index];
  if (!entry) return null;
  return (
    <ViewedCard
      key={`${entry.card.id}:${attempt}`}
      {...props}
      entry={entry}
      takeFocus={moved.current}
      onIndex={(next) => {
        moved.current = true;
        props.onIndex(next);
      }}
      onAgain={() => {
        moved.current = true;
        setAttempt((n) => n + 1);
      }}
    />
  );
}

function ViewedCard({
  entries,
  entry,
  index,
  onIndex,
  onAgain,
  takeFocus,
  dock = false,
  actions,
  end,
  showLinks = true,
}: CardViewerProps & { entry: StudyEntry; takeFocus: boolean; onAgain: () => void }) {
  const { t } = useTranslation();
  const resolved = useMemo(() => resolveCard(entry), [entry]);
  const [revealed, setRevealed] = useState(false);
  const [revealSignal, setRevealSignal] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const hasPrevious = index > 0;
  const hasNext = index < entries.length - 1;
  const shown = resolved.kind === 'ok';

  const onReveal = useCallback(() => setRevealed(true), []);
  // A type with its own view runs its reveal logic first and then reports back.
  const reveal = () => {
    if (shown && resolved.Review) setRevealSignal((n) => n + 1);
    else setRevealed(true);
  };
  const tap = useCardTap(resolved, revealed, reveal);

  useEffect(() => {
    if (!takeFocus) return;
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [takeFocus]);

  const onKey = (e: KeyboardEvent) => {
    const { target } = e;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (e.key === 'ArrowLeft' && hasPrevious) onIndex(index - 1);
    else if (e.key === 'ArrowRight' && hasNext) onIndex(index + 1);
    else if (e.key === ' ' || e.key === 'Enter') {
      // A focused link or button handles its own activation.
      if (target instanceof HTMLElement && target.closest('a, button, summary, [role="button"]'))
        return;
      e.preventDefault();
      if (!revealed && shown) reveal();
      else if (hasNext) onIndex(index + 1);
    }
  };
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const view = shown ? resolved.view : undefined;
  const bigButton = (label: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="ka-btn ka-btn--primary ka-btn--l flex-1">
      {label}
    </button>
  );
  let main: ReactNode = <div className="flex flex-1 flex-col">{end}</div>;
  if (!revealed && shown) main = bigButton(t(view?.revealLabelKey ?? 'study.reveal'), reveal);
  else if (hasNext) main = bigButton(t('cardView.next'), () => onIndex(index + 1));
  return (
    <div className="flex flex-col gap-4">
      <div
        ref={card}
        tabIndex={-1}
        data-autofocus
        role="group"
        aria-label={t('study.progress', { position: index + 1, total: entries.length })}
        {...tap.handlers}
        className={`ka-glass ka-study-card ${tap.className} flex flex-col justify-center gap-4 border-l-8 px-6 py-10 outline-none`}
        style={{ borderLeftColor: entry.deck.color }}
        data-testid="card-view"
      >
        <CardTypeLabel typeId={entry.note.type} />
        <CardStage
          entry={entry}
          resolved={resolved}
          mode="offSchedule"
          revealed={revealed}
          revealSignal={revealSignal}
          onReveal={onReveal}
          onFailedSubItemsChange={() => undefined}
          readOnly
          showLinks={showLinks}
        />
      </div>
      {dock && (
        <>
          <p className="hidden text-xs text-muted md:block">{t('cardView.shortcuts')}</p>
          <div aria-hidden="true" className="h-36" />
        </>
      )}
      <div className={dock ? 'ka-dock' : 'flex flex-col gap-2'} data-testid="card-view-controls">
        <div className="flex flex-wrap justify-center gap-2">
          {/* Keeps its place while hidden, so the buttons below do not jump. */}
          <button
            type="button"
            disabled={!revealed}
            onClick={onAgain}
            className={`ka-btn ka-btn--glass ka-btn--compact ${revealed ? '' : 'invisible'}`}
          >
            <Icon name="undo" size={16} />
            {t('cardView.again')}
          </button>
          {actions?.(entry)}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasPrevious}
            onClick={() => onIndex(index - 1)}
            aria-label={t('cardView.previous')}
            className="ka-btn ka-btn--secondary ka-btn--icon"
          >
            <Icon name="left" />
          </button>
          {main}
          <button
            type="button"
            disabled={!hasNext}
            onClick={() => onIndex(index + 1)}
            aria-label={t('cardView.skip')}
            className="ka-btn ka-btn--secondary ka-btn--icon"
          >
            <Icon name="chevron" />
          </button>
        </div>
      </div>
    </div>
  );
}
