import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  exploreReducer,
  type ExploreEvent,
  type ExploreState,
  initialExplore,
  subItemsOf,
  type IoFields,
} from '@kartei/card-types';
import { renderMarkdown } from '@kartei/content';
import { ModalScrim } from '../../a11y/ModalScrim';
import { AnswerPanel } from '../shared/AnswerPanel';
import type { ReviewProps } from '../types';
import './io.css';
import { IoPicture, type FieldView } from './IoPicture';
import { useLooks } from './looks';

/** How long the enlarged answer stays: about two seconds, long texts a little longer. */
function spotlightMs(answer: string): number {
  return Math.min(5000, 2000 + Math.max(0, answer.length - 40) * 40);
}

/** Review view of image occlusion: the picture with stickers, or a list when it is missing. */
export function IoReview({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  onFailedSubItemsChange,
  previousFailedSubItems,
  resolveMedia,
}: ReviewProps<IoFields>) {
  const { t } = useTranslation();
  const items = useMemo(() => subItemsOf(fields), [fields]);
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const explore = fields.mode === 'explore';
  const target = card.key.startsWith('s:') ? card.key.slice(2) : undefined;

  const [state, dispatch] = useReducer(
    (s: ExploreState, e: ExploreEvent) => exploreReducer(s, e, ids),
    undefined,
    () => initialExplore(ids),
  );

  // The field touched last: its answer is repeated larger when the writing is small.
  const [spotlight, setSpotlight] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  // It covers its neighbours, so it goes away by itself.
  const spotlightAnswer = fields.masks.find((m) => m.id === spotlight)?.answer?.trim() ?? '';
  useEffect(() => {
    if (spotlight === null) return;
    const id = window.setTimeout(() => setSpotlight(null), spotlightMs(spotlightAnswer));
    return () => window.clearTimeout(id);
  }, [spotlight, spotlightAnswer]);

  // Marks go out before the reveal so the log of this rating contains them. Any marked field
  // recommends "again" (Melli); marking or unmarking after the reveal updates the recommendation.
  const sent = useRef<'fail' | 'none' | null>(null);
  useEffect(() => {
    if (!explore) return;
    onFailedSubItemsChange?.(state.failed);
    const key = state.failed.length > 0 ? 'fail' : 'none';
    if (state.complete && sent.current !== key) {
      sent.current = key;
      onReveal(key === 'fail' ? { suggested: 'fail' } : undefined);
    }
  }, [explore, state, onReveal, onFailedSubItemsChange]);

  const lastSignal = useRef(revealSignal);
  useEffect(() => {
    if (revealSignal === lastSignal.current) return;
    lastSignal.current = revealSignal;
    setSpotlight(null);
    if (explore) dispatch({ type: 'revealAll' });
    else if (!revealed) onReveal();
  }, [revealSignal, explore, revealed, onReveal]);

  const views: FieldView[] = items.map((item, i) => {
    const masks = item.maskIds.map((id) => fields.masks.find((m) => m.id === id));
    const hasAnswer = masks.some((m) => (m?.answer?.trim() ?? '') !== '');
    const isTarget = !explore && item.id === target;
    let open: boolean;
    if (explore) open = state.revealed.includes(item.id);
    else if (isTarget) open = revealed;
    else open = fields.mode === 'guessOneShowRest' && target !== undefined;
    return {
      item,
      n: i + 1,
      hasAnswer,
      state: open ? 'open' : 'hidden',
      failed: explore && state.failed.includes(item.id),
      previous: previousFailedSubItems.includes(item.id),
      target: isTarget,
      neutral: !explore && !isTarget,
    };
  });

  // Labels on the image can be tiny, so the asked field also gets the answer in words.
  const asked = revealed ? views.find((v) => v.target && v.hasAnswer) : undefined;

  const activate = (v: FieldView) => {
    if (explore) dispatch({ type: 'tap', subItemId: v.item.id });
    else if (v.target && !revealed) onReveal();
  };

  const nameOf = (v: FieldView): string => {
    const base =
      v.state === 'open'
        ? v.hasAnswer
          ? v.item.label
          : t('cardTypes.image-occlusion.review.fieldOpen', { n: v.n })
        : t(
            v.previous
              ? 'cardTypes.image-occlusion.review.fieldHiddenPrevious'
              : 'cardTypes.image-occlusion.review.fieldHidden',
            { n: v.n },
          );
    return v.failed ? t('cardTypes.image-occlusion.review.fieldFailed', { name: base }) : base;
  };

  const headerSource = fields.header?.trim() ?? '';
  // Header from Anki (plain Markdown, no citations). renderMarkdown sanitizes its output (A6),
  // so injecting it is safe.
  const headerHtml = useMemo(
    () => (headerSource === '' ? null : renderMarkdown(headerSource, { resolveMedia })),
    [headerSource, resolveMedia],
  );
  const header =
    headerHtml === null ? null : (
      <div className="text-[1.25rem] leading-snug font-semibold">
        <div
          className="markdown"
          data-testid="io-header"
          dangerouslySetInnerHTML={{ __html: headerHtml }}
        />
      </div>
    );

  const url = fields.image.mediaId ? resolveMedia(fields.image.mediaId) : undefined;
  const { ready, looks } = useLooks(fields, url);
  const ratio =
    fields.image.width > 0 && fields.image.height > 0
      ? fields.image.width / fields.image.height
      : 4 / 3;
  if (url === undefined) {
    // Image missing: the fields stay usable as a list.
    return (
      <div className="flex flex-col gap-3" data-testid="io-review">
        {header}
        <p className="io-placeholder" role="status">
          {t('cardTypes.image-occlusion.review.imageMissing')}
        </p>
        <ul className="flex flex-col gap-2">
          {views.map((v) => (
            <li key={v.item.id}>
              <button
                type="button"
                className={`ka-btn ka-btn--secondary${v.failed ? ' ka-btn--danger' : ''}`}
                aria-pressed={v.failed}
                onClick={() => activate(v)}
              >
                {nameOf(v)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  // Opened boxes show their own writing. It may differ from the entered answers, so those follow
  // in words once everything is open.
  const words = views.every((v) => explore && v.state === 'open')
    ? [
        ...new Set(
          views
            .flatMap((v) => v.item.maskIds)
            .filter((id) => looks.get(id)?.writing === true)
            .map((id) => fields.masks.find((m) => m.id === id)?.answer?.trim() ?? '')
            .filter((answer) => answer !== ''),
        ),
      ]
    : [];

  const picture = (large: boolean) => {
    return (
      <IoPicture
        fields={fields}
        views={views}
        url={url}
        ratio={ratio}
        looks={looks}
        ready={ready}
        nameOf={nameOf}
        onActivate={activate}
        spotlight={asked ? null : spotlight}
        onSpotlight={setSpotlight}
        header={large ? null : header}
        large={large}
        onLarge={setLarge}
      />
    );
  };

  return (
    <div className="io-review flex flex-col gap-3" data-testid="io-review">
      {/* The place on the card stays taken while the picture fills the screen. */}
      <div className="io-bleed" inert={large}>
        {picture(false)}
      </div>
      {large && (
        <ModalScrim onClose={() => setLarge(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('cardTypes.image-occlusion.review.large')}
            className="io-large"
          >
            {picture(true)}
          </div>
        </ModalScrim>
      )}
      {words.length > 0 && (
        <ul
          className="io-words"
          aria-label={t('cardTypes.image-occlusion.review.words')}
          data-testid="io-words"
        >
          {words.map((answer) => (
            <li key={answer}>{answer}</li>
          ))}
        </ul>
      )}
      {asked && <AnswerPanel>{asked.item.label}</AnswerPanel>}
    </div>
  );
}
