import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { freeTextType, hasKeywords, type FreeTextFields } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { AnswerPanel } from '../shared/AnswerPanel';
import type { ReviewProps } from '../types';
import { Markdown } from './shared';

function FreeTextReviewInner({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<FreeTextFields>) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');
  const textRef = useRef(text);
  textRef.current = text;
  const withKeywords = hasKeywords(fields);

  // A signal that already existed when the card appeared belongs to the previous card.
  const handled = useRef(revealSignal);
  useEffect(() => {
    if (revealSignal === handled.current) return;
    handled.current = revealSignal;
    if (revealed) return;
    // The typed text is deliberately not reported: it is never stored (ADR 0019 section 4).
    if (!withKeywords) {
      onReveal();
      return;
    }
    const result = freeTextType.grade?.(fields, card, { text: textRef.current });
    onReveal({ suggested: result?.suggested ?? 'fail' });
  }, [revealSignal, revealed, fields, card, onReveal, withKeywords]);

  const match = revealed && withKeywords ? freeTextType.grade?.(fields, card, { text }) : undefined;
  const found = (match?.detail?.found as string[] | undefined) ?? [];
  const missing = (match?.detail?.missing as string[] | undefined) ?? [];
  const extra = fields.extra.trim();

  return (
    <div className="flex flex-col gap-4" data-testid="free-text-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      {!revealed ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-answer`} className="font-medium">
            {t('cardTypes.freeText.yourAnswer')}
          </label>
          <textarea
            id={`${id}-answer`}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="ka-input"
            aria-keyshortcuts="Control+Enter"
          />
          <p className="ka-keyboard-only text-sm text-muted">{t('cardTypes.freeText.keyHint')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <section
            aria-label={t('cardTypes.freeText.yourAnswer')}
            data-testid="free-text-own"
            className="ka-own-answer"
          >
            <h3 className="text-sm font-medium text-muted">{t('cardTypes.freeText.yourAnswer')}</h3>
            {text.trim() === '' ? (
              <p className="text-muted">{t('cardTypes.freeText.noAnswer')}</p>
            ) : (
              <p className="whitespace-pre-wrap">{text}</p>
            )}
          </section>
          <AnswerPanel label={t('cardTypes.freeText.modelAnswer')} data-testid="free-text-model">
            <Markdown source={fields.answer} resolveMedia={resolveMedia} />
            {extra !== '' && <Markdown source={extra} resolveMedia={resolveMedia} />}
          </AnswerPanel>
        </div>
      )}
      {revealed && withKeywords && (
        <ul aria-label={t('cardTypes.freeText.keywords')} className="flex flex-wrap gap-2">
          {found.map((k) => (
            <li
              key={`f-${k}`}
              data-testid="keyword-found"
              className="flex items-center gap-1 rounded-[var(--ka-radius-m)] border-2 border-success bg-success-soft px-2 py-1"
            >
              <Icon name="circleCheck" size={16} />
              {k}
              <span className="sr-only">{t('cardTypes.freeText.found')}</span>
            </li>
          ))}
          {missing.map((k) => (
            <li
              key={`m-${k}`}
              data-testid="keyword-missing"
              className="flex items-center gap-1 rounded-[var(--ka-radius-m)] border-2 border-danger bg-danger-soft px-2 py-1"
            >
              <Icon name="circleX" size={16} />
              {k}
              <span className="sr-only">{t('cardTypes.freeText.missing')}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Review view of the free-text card (ADR 0019 section 4); recommends only with keywords. */
export function FreeTextReview(props: ReviewProps<FreeTextFields>) {
  // A new card (other fields object) starts with an empty text field.
  const ids = useRef(new WeakMap<object, number>());
  const counter = useRef(0);
  let n = ids.current.get(props.fields);
  if (n === undefined) {
    n = ++counter.current;
    ids.current.set(props.fields, n);
  }
  return <FreeTextReviewInner key={`${props.card.key}-${n}`} {...props} />;
}
