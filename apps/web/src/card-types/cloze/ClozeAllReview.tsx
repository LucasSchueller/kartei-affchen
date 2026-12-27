import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { clozeType, type CardRef, type ClozeFields } from '@kartei/card-types';
import { renderMarkdown } from '@kartei/content';
import type { ReviewProps } from '../types';

/** The card with all clozes in one (key `all`) is the one reviewed by this view. */
export const isAllCard = (card: CardRef): boolean => card.key === 'all';

const HIDDEN = '.cloze-hidden[data-cloze-index]';

function indexOf(el: Element | null): number | undefined {
  const hit = el?.closest(HIDDEN);
  const n = hit ? Number(hit.getAttribute('data-cloze-index')) : Number.NaN;
  return Number.isInteger(n) ? n : undefined;
}

/**
 * Review of "all clozes in one card": each cloze opens on its own (tap, Enter or Space on the
 * focused cloze, Tab moves between them); the primary action opens all of them. Opening the last
 * one reveals the card, like the explore mode of image occlusion (Melli, ADR 0010).
 */
export function ClozeAllReview({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<ClozeFields>) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<readonly number[]>([]);
  const [total, setTotal] = useState(0);
  const refocus = useRef(false);

  const html = useMemo(() => {
    const faces = clozeType.faces(fields, card);
    return renderMarkdown(faces.front, {
      resolveMedia,
      cloze: { active: faces.cloze?.active ?? 'all', reveal: revealed, revealed: [...opened] },
    });
  }, [fields, card, revealed, opened, resolveMedia]);

  // The hidden spans are plain HTML from the renderer; make them operable here.
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const hidden = [...root.querySelectorAll<HTMLElement>(HIDDEN)];
    for (const el of hidden) {
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', t('cardTypes.cloze.review.hiddenGap'));
    }
    setTotal(root.querySelectorAll('.cloze[data-cloze-index]').length);
    if (refocus.current) {
      refocus.current = false;
      hidden[0]?.focus();
    }
  }, [html, t]);

  // Opening the last gap reveals the card (so the rating buttons appear).
  const fired = useRef(false);
  useEffect(() => {
    if (total > 0 && opened.length >= total && !revealed && !fired.current) {
      fired.current = true;
      onReveal();
    }
  }, [total, opened, revealed, onReveal]);

  // The primary action opens everything. A signal from before this card appeared is not ours.
  const lastSignal = useRef(revealSignal);
  useEffect(() => {
    if (revealSignal === lastSignal.current) return;
    lastSignal.current = revealSignal;
    if (!revealed && !fired.current) {
      fired.current = true;
      onReveal();
    }
  }, [revealSignal, revealed, onReveal]);

  const open = (i: number, byKeyboard: boolean): void => {
    refocus.current = byKeyboard;
    setOpened((cur) => (cur.includes(i) ? cur : [...cur, i]));
  };
  const onClick = (e: MouseEvent): void => {
    const i = indexOf(e.target instanceof Element ? e.target : null);
    if (i !== undefined) open(i, false);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const i = indexOf(e.target instanceof Element ? e.target : null);
    if (i === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    open(i, true);
  };

  return (
    <div className="flex flex-col gap-4" data-testid="cloze-all-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        {/* renderMarkdown sanitizes its output, so injecting it is safe here. */}
        <div
          ref={box}
          className="markdown [&_.cloze-hidden]:cursor-pointer"
          onClick={onClick}
          onKeyDown={onKeyDown}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </section>
    </div>
  );
}
