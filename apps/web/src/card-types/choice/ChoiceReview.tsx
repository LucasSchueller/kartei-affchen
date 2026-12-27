import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isTyping } from '../../a11y/keys';
import { renderMarkdown } from '@kartei/content';
import { choiceType, orderOptions, type ChoiceFields } from '@kartei/card-types';
import { createRng } from '@kartei/session';
import { Icon, Pill } from '@kartei/ui';
import { useResolveSource } from '../../sources/inline';
import type { ReviewProps } from '../types';

function Markdown({
  source,
  resolveMedia,
}: {
  source: string;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}) {
  const resolveSource = useResolveSource();
  const html = useMemo(
    () => renderMarkdown(source, { resolveMedia, resolveSource }),
    [source, resolveMedia, resolveSource],
  );
  // renderMarkdown sanitizes its output, so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

function ChoiceReviewInner({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<ChoiceFields>) {
  const { t } = useTranslation();
  // One seed per display: the order stays stable across re-renders and the reveal.
  const [seed] = useState(newSeed);
  const options = useMemo(() => orderOptions(fields, createRng(seed)), [fields, seed]);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const multiple = fields.kind === 'multiple';

  function toggle(id: string) {
    setSelected((current) => {
      if (!multiple) return [id];
      return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    });
  }
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;

  // "Check": grades the selection (an empty one is wrong) and only recommends a rating.
  // A signal that already existed when the card appeared belongs to the previous card.
  const handled = useRef(revealSignal);
  useEffect(() => {
    if (revealSignal === handled.current) return;
    handled.current = revealSignal;
    if (revealed) return;
    const response = { selected: [...selectedRef.current] };
    const result = choiceType.grade?.(fields, card, response);
    onReveal({ suggested: result?.suggested ?? 'fail', response });
  }, [revealSignal, revealed, fields, card, onReveal]);

  // Digits choose options before checking.
  useEffect(() => {
    if (revealed) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (isTyping(target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!/^[1-9]$/.test(e.key)) return;
      const option = options[Number(e.key) - 1];
      if (option) toggleRef.current(option.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, options]);

  // A right answer may be a lucky guess: remind to rate it as not known then (ADR 0013 section 8).
  const answeredRight =
    revealed && choiceType.grade?.(fields, card, { selected: [...selected] })?.suggested !== 'fail';

  const name = `choice-${card.key}-${seed}`;
  return (
    <div className="flex flex-col gap-4" data-testid="choice-card">
      <section aria-label={t('study.front')} className="flex flex-col gap-2">
        {fields.negated && (
          <div>
            <Pill data-testid="choice-negated">{t('cardTypes.choice.negatedPill')}</Pill>
          </div>
        )}
        <div className="text-[1.625rem] leading-snug font-semibold">
          <Markdown source={fields.question} resolveMedia={resolveMedia} />
        </div>
        {!revealed && (
          <p className="text-sm text-muted">
            {t(multiple ? 'cardTypes.choice.hintMultiple' : 'cardTypes.choice.hintSingle')}
          </p>
        )}
      </section>
      <div
        role={multiple ? 'group' : 'radiogroup'}
        aria-label={t('cardTypes.choice.options')}
        className="flex flex-col gap-2"
      >
        {options.map((option, index) => {
          const checked = selected.includes(option.id);
          const explanation = option.explanation?.trim();
          const statusKey = option.correct
            ? fields.negated
              ? 'cardTypes.choice.doesNotApply'
              : 'cardTypes.choice.right'
            : fields.negated
              ? 'cardTypes.choice.applies'
              : 'cardTypes.choice.wrong';
          const tone = revealed
            ? option.correct
              ? 'border-success bg-success-soft'
              : checked
                ? 'border-danger bg-danger-soft'
                : 'border-line-subtle text-muted'
            : checked
              ? 'border-primary bg-primary-soft'
              : 'border-line';
          return (
            <label
              key={option.id}
              data-testid="choice-option"
              data-state={revealed ? (option.correct ? 'right' : 'wrong') : undefined}
              className={`ka-option flex min-h-[56px] cursor-pointer items-start gap-3 rounded-[var(--ka-radius-m)] border-2 px-4 py-3 ${tone}`}
            >
              <input
                type={multiple ? 'checkbox' : 'radio'}
                name={name}
                value={option.id}
                checked={checked}
                disabled={revealed}
                onChange={() => toggle(option.id)}
                className="mt-1.5 h-5 w-5"
                {...(index < 9 ? { 'aria-keyshortcuts': String(index + 1) } : {})}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className={`text-lg ${revealed && option.correct ? 'font-semibold' : ''}`}>
                  {index < 9 && !revealed && (
                    <span aria-hidden="true" className="mr-2 text-muted">
                      {index + 1}
                    </span>
                  )}
                  {option.text}
                </span>
                {revealed && (
                  <span className="flex items-center gap-1 text-sm font-medium">
                    <Icon name={option.correct ? 'circleCheck' : 'circleX'} size={16} />
                    {t(statusKey)}
                    {checked && (
                      <span className="text-muted">{`· ${t('cardTypes.choice.chosen')}`}</span>
                    )}
                  </span>
                )}
                {revealed && explanation && (
                  <span className="text-sm text-secondary" data-testid="choice-explanation">
                    <Markdown source={explanation} resolveMedia={resolveMedia} />
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {answeredRight && (
        <p className="text-sm text-muted" data-testid="choice-guess-hint">
          {t('cardTypes.choice.guessHint')}
        </p>
      )}
    </div>
  );
}

/** Review view of single and multiple choice (ADR 0010 section 5); recommends, never rates. */
export function ChoiceReview(props: ReviewProps<ChoiceFields>) {
  // A new card (other fields object) starts with a fresh selection and seed.
  const ids = useRef(new WeakMap<object, number>());
  const counter = useRef(0);
  let id = ids.current.get(props.fields);
  if (id === undefined) {
    id = ++counter.current;
    ids.current.set(props.fields, id);
  }
  return <ChoiceReviewInner key={`${props.card.key}-${id}`} {...props} />;
}
