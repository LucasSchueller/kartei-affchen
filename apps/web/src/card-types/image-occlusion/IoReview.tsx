import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  exploreReducer,
  type ExploreEvent,
  type ExploreState,
  initialExplore,
  polygonBounds,
  subItemsOf,
  type IoFields,
  type IoSubItem,
  type Mask,
} from '@kartei/card-types';
import { renderMarkdown } from '@kartei/content';
import { Icon } from '@kartei/ui';
import { AnswerPanel } from '../shared/AnswerPanel';
import type { ReviewProps } from '../types';
import './io.css';
import { usePanZoom } from './usePanZoom';

type FieldState = 'hidden' | 'open';

interface FieldView {
  item: IoSubItem;
  /** 1-based position, used in the accessible name when there is no answer text. */
  n: number;
  hasAnswer: boolean;
  state: FieldState;
  failed: boolean;
  previous: boolean;
  /** The guessed field of a guess-one card. */
  target: boolean;
  /** Hidden but not the target of a guess-one card. */
  neutral: boolean;
}

const FRAME_MAX_HEIGHT = '70vh';

function bounds(mask: Mask) {
  return mask.shape === 'polygon' ? polygonBounds(mask.points ?? []) : mask;
}

function Shape({ mask }: { mask: Mask }) {
  if (mask.shape === 'ellipse') {
    return (
      <ellipse
        className="io-shape"
        cx={mask.x + mask.w / 2}
        cy={mask.y + mask.h / 2}
        rx={mask.w / 2}
        ry={mask.h / 2}
      />
    );
  }
  if (mask.shape === 'polygon') {
    return (
      <polygon
        className="io-shape"
        points={(mask.points ?? []).map((p) => p.join(',')).join(' ')}
      />
    );
  }
  return <rect className="io-shape" x={mask.x} y={mask.y} width={mask.w} height={mask.h} />;
}

function pct(n: number): string {
  return `${n * 100}%`;
}

/** Review view of image occlusion: image plus an SVG layer of focusable fields. */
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

  const onKey = (v: FieldView) => (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      activate(v);
    }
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
  const { frameRef, transform, zoomIn, zoomOut, maximize, handlers } = usePanZoom();
  const ratio =
    fields.image.width > 0 && fields.image.height > 0
      ? fields.image.width / fields.image.height
      : 4 / 3;
  const defaults = fields.style;

  const classOf = (v: FieldView) =>
    [
      'io-field',
      v.state === 'open' ? 'io-field--open' : 'io-field--hidden',
      v.neutral && v.state === 'hidden' ? 'io-field--neutral' : '',
      v.target && v.state === 'hidden' ? 'io-field--target' : '',
      v.previous && v.state === 'hidden' ? 'io-field--previous' : '',
      v.state === 'open' && !v.neutral ? 'io-field--answer' : '',
      v.failed ? 'io-field--failed' : '',
    ]
      .filter(Boolean)
      .join(' ');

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

  const stageStyle: CSSProperties = {
    transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
  };
  const frameStyle: CSSProperties = {
    aspectRatio: String(ratio),
    width: `min(100%, calc(${FRAME_MAX_HEIGHT} * ${ratio}))`,
  };

  return (
    <div className="flex flex-col gap-3" data-testid="io-review">
      {header}
      <div
        className="flex justify-end gap-2"
        role="toolbar"
        aria-label={t('cardTypes.image-occlusion.review.zoom')}
      >
        <button
          type="button"
          className="ka-btn ka-btn--glass ka-btn--icon"
          onClick={zoomOut}
          aria-label={t('cardTypes.image-occlusion.review.zoomOut')}
        >
          <Icon name="zoomOut" size={24} />
        </button>
        <button
          type="button"
          className="ka-btn ka-btn--glass ka-btn--icon"
          onClick={zoomIn}
          aria-label={t('cardTypes.image-occlusion.review.zoomIn')}
        >
          <Icon name="zoomIn" size={24} />
        </button>
        <button
          type="button"
          className="ka-btn ka-btn--glass ka-btn--icon"
          onClick={maximize}
          aria-label={t('cardTypes.image-occlusion.review.zoomReset')}
        >
          <Icon name="maximize" size={24} />
        </button>
      </div>
      <div
        ref={frameRef}
        className="io-frame"
        style={frameStyle}
        {...handlers}
        data-testid="io-frame"
      >
        <div className="io-stage" style={stageStyle} data-testid="io-stage">
          <img src={url} alt={t('cardTypes.image-occlusion.review.imageAlt')} draggable={false} />
          <svg className="io-svg" viewBox="0 0 1 1" preserveAspectRatio="none">
            {views.map((v) => {
              const first = fields.masks.find((m) => m.id === v.item.maskIds[0]);
              const style = {
                '--io-fill': first?.color ?? defaults?.color,
                '--io-opacity': first?.opacity ?? defaults?.opacity,
              } as CSSProperties;
              return (
                <g
                  key={v.item.id}
                  role="button"
                  tabIndex={0}
                  data-field={v.item.id}
                  data-pan-ignore=""
                  aria-label={nameOf(v)}
                  className={classOf(v)}
                  style={style}
                  onClick={() => activate(v)}
                  onKeyDown={onKey(v)}
                >
                  {v.item.maskIds.map((id) => {
                    const mask = fields.masks.find((m) => m.id === id);
                    return mask ? <Shape key={id} mask={mask} /> : null;
                  })}
                </g>
              );
            })}
          </svg>
          {views.map((v) =>
            v.item.maskIds.map((id) => {
              const mask = fields.masks.find((m) => m.id === id);
              if (!mask) return null;
              const b = bounds(mask);
              const box: CSSProperties = {
                left: pct(b.x),
                top: pct(b.y),
                width: pct(b.w),
                height: pct(b.h),
              };
              const answer = (mask.answer ?? '').trim();
              const hint = (mask.hint ?? '').trim();
              return (
                <div key={id} aria-hidden="true">
                  {v.state === 'open' && answer !== '' && (
                    <span
                      className={`io-label${v.neutral || v.failed ? '' : ' io-label--answer'}`}
                      style={box}
                    >
                      {answer}
                    </span>
                  )}
                  {v.state === 'hidden' && v.target && hint !== '' && (
                    <span className="io-label" style={box}>
                      {hint}
                    </span>
                  )}
                  {v.failed && (
                    <span className="io-mark" style={box} data-testid="io-mark">
                      <Icon name="x" size={24} />
                    </span>
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>
      {asked && <AnswerPanel>{asked.item.label}</AnswerPanel>}
    </div>
  );
}
