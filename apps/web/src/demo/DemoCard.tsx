import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardTypeDefinition, SuggestedRating } from '@kartei/card-types';
import { TextFacesReview } from '../card-types/TextFacesReview';
import type { RevealDetail } from '../card-types/types';
import { resolveCard } from '../study/resolveCard';
import { useCardTap } from '../study/useCardTap';
import { resolveDemoMedia } from './examples';

const NOTHING_FAILED: readonly string[] = [];

interface DemoCardProps {
  def: CardTypeDefinition<unknown>;
  fields: unknown;
}

function DemoTurn({
  def,
  fields,
  ordinal,
  takeFocus,
  onAgain,
  onNext,
}: DemoCardProps & {
  ordinal: number;
  /** The button that led here is gone, so the card takes the focus. */
  takeFocus: boolean;
  onAgain: () => void;
  /** Missing on the last card. */
  onNext: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const [revealSignal, setRevealSignal] = useState(0);
  const [suggested, setSuggested] = useState<SuggestedRating | undefined>(undefined);
  const resolved = useMemo(
    () =>
      resolveCard({
        note: { type: def.id, typeVersion: def.version, fields: fields as Record<string, unknown> },
        card: { ordinal },
      }),
    [def, fields, ordinal],
  );
  // Type views report again when marks change after the reveal, so this only takes over the state.
  const onReveal = useCallback((detail?: RevealDetail) => {
    setRevealed(true);
    setSuggested(detail?.suggested);
  }, []);

  const reveal = () => {
    if (resolved.kind === 'ok' && resolved.Review) setRevealSignal((n) => n + 1);
    else onReveal();
  };
  const tap = useCardTap(resolved, revealed, reveal);

  const cardBox = useRef<HTMLDivElement>(null);
  const followUp = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus) cardBox.current?.focus();
  }, [takeFocus]);
  // The reveal button disappears with its focus. A field of the card that was tapped keeps it.
  useEffect(() => {
    if (revealed && document.activeElement === document.body) {
      followUp.current?.focus({ preventScroll: true });
    }
  }, [revealed]);

  if (resolved.kind !== 'ok') return <p role="alert">{t('study.unsupported')}</p>;
  const { Review, view, ref, faces } = resolved;
  return (
    <>
      <div
        ref={cardBox}
        role="group"
        aria-label={t('demo.example')}
        tabIndex={-1}
        {...tap.handlers}
        className={`outline-none ka-glass ka-study-card ${tap.className} flex flex-col justify-center gap-4 border-l-8 border-l-primary px-6 py-8`}
      >
        <div className="ka-reading flex flex-col gap-4">
          {Review && (
            <Review
              fields={resolved.fields}
              card={ref}
              mode="scheduled"
              revealed={revealed}
              revealSignal={revealSignal}
              onReveal={onReveal}
              previousFailedSubItems={NOTHING_FAILED}
              resolveMedia={resolveDemoMedia}
            />
          )}
          {!Review && faces && (
            <TextFacesReview faces={faces} revealed={revealed} resolveMedia={resolveDemoMedia} />
          )}
        </div>
      </div>
      <p role="status" className="text-sm text-muted" data-testid="demo-after">
        {revealed && t(`demo.after.${suggested ?? 'none'}`)}
      </p>
      <div className="flex flex-wrap gap-2">
        {!revealed && (
          <button type="button" className="ka-btn ka-btn--primary" onClick={reveal}>
            {t(view?.revealLabelKey ?? 'study.reveal')}
          </button>
        )}
        {revealed && onNext && (
          <button type="button" ref={followUp} className="ka-btn ka-btn--primary" onClick={onNext}>
            {t('demo.next')}
          </button>
        )}
        {revealed && (
          <button
            type="button"
            ref={onNext ? undefined : followUp}
            className="ka-btn ka-btn--secondary"
            onClick={onAgain}
          >
            {t('demo.again')}
          </button>
        )}
      </div>
    </>
  );
}

/**
 * Tries out one example note with the real study views. Nothing is stored: there is no session,
 * no rating and no entry in the local database.
 */
export function DemoCard({ def, fields }: DemoCardProps) {
  const { t } = useTranslation();
  const cards = useMemo(() => def.generateCards(fields), [def, fields]);
  const [index, setIndex] = useState(0);
  // Every turn starts fresh, also the same card again.
  const [turn, setTurn] = useState(0);
  const card = cards[index];
  if (!card) return null;
  const go = (to: number) => {
    setIndex(to);
    setTurn((n) => n + 1);
  };
  return (
    <div className="flex flex-col gap-4" data-testid="demo-card">
      {cards.length > 1 && (
        <p className="text-sm text-muted">
          {`${t('demo.cardsFromNote', { total: cards.length })} ${t('demo.card', { n: index + 1, total: cards.length })}`}
        </p>
      )}
      <DemoTurn
        key={turn}
        def={def}
        fields={fields}
        ordinal={card.ordinal}
        takeFocus={turn > 0}
        onAgain={() => go(0)}
        onNext={index + 1 < cards.length ? () => go(index + 1) : undefined}
      />
    </div>
  );
}
