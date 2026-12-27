import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  matchType,
  orderRights,
  wrongPairs,
  type MatchAssignment,
  type MatchFields,
  type MatchPair,
} from '@kartei/card-types';
import { createRng } from '@kartei/session';
import { Icon, motion } from '@kartei/ui';
import { inOpenMenu, isTyping } from '../../a11y/keys';
import { Mascot } from '../../theme/mascot';
import { motionAllowed } from '../../theme/motionAllowed';
import { Markdown } from '../free-text/shared';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import { Tappable } from '../shared/Tappable';
import type { ReviewProps } from '../types';
import './match.css';

const base = 'cardTypes.match';
type Resolve = ReviewProps<unknown>['resolveMedia'];

/** The next term without an answer after `from`, starting over at the top. */
function nextOpen(
  pairs: readonly MatchPair[],
  assigned: MatchAssignment,
  from: string,
): string | undefined {
  const at = pairs.findIndex((p) => p.id === from);
  return [...pairs.slice(at + 1), ...pairs.slice(0, at + 1)].find(
    (p) => assigned[p.id] === undefined,
  )?.id;
}

/** Lets the chosen answer travel from its place in the list to its term. */
function flyIn(element: HTMLElement, from: DOMRect): void {
  if (!motionAllowed()) return;
  const to = element.getBoundingClientRect();
  element.animate?.(
    [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, {}],
    { duration: motion.duration.slow, easing: motion.easing.standard },
  );
}

/** The checked card: every pair with the own choice, and the solution where it was wrong. */
function Result({
  fields,
  assigned,
  resolveMedia,
}: {
  fields: MatchFields;
  assigned: MatchAssignment;
  resolveMedia: Resolve;
}) {
  const { t } = useTranslation();
  const wrong = wrongPairs(fields, assigned) ?? [];
  const total = fields.pairs.length;
  const right = total - wrong.length;
  return (
    <>
      <div className="flex items-center gap-3" data-answer="" data-testid="match-summary">
        <Mascot mood={wrong.length === 0 ? 'joy' : 'encourage'} size={48} />
        <p role="status" className="text-lg font-semibold">
          {wrong.length === 0
            ? t(`${base}.allRight`)
            : t(`${base}.someRight`, { count: right, total })}
        </p>
      </div>
      <ul aria-label={t(`${base}.result`)} className="flex flex-col gap-3">
        {fields.pairs.map((pair, i) => {
          const chosen = fields.pairs.find((p) => p.id === assigned[pair.id]);
          const bad = wrong.includes(pair.id);
          return (
            <li
              key={pair.id}
              className="ka-match-pair"
              data-testid="match-result"
              data-state={bad ? 'wrong' : 'right'}
              style={{ '--ka-i': i } as CSSProperties}
            >
              <div className="ka-match-head">
                <div className="min-w-0 flex-1">
                  <Markdown source={pair.left} resolveMedia={resolveMedia} />
                </div>
                <span
                  className={`flex shrink-0 items-center gap-1 text-sm ${bad ? 'text-danger' : 'text-success'}`}
                >
                  <Icon name={bad ? 'circleX' : 'circleCheck'} size={24} />
                  {t(bad ? `${base}.wrong` : `${base}.right`)}
                </span>
              </div>
              <div className="ka-match-answer flex flex-col gap-2">
                {!bad && <Markdown source={pair.right} resolveMedia={resolveMedia} />}
                {bad && (
                  <>
                    <div className="ka-solution" data-testid="match-solution">
                      <p className="flex items-center gap-1 text-sm font-medium text-success">
                        <Icon name="check" size={16} />
                        {t(`${base}.solution`)}
                      </p>
                      <Markdown source={pair.right} resolveMedia={resolveMedia} />
                    </div>
                    {chosen ? (
                      <div className="px-3 text-sm text-secondary" data-testid="match-own">
                        <p className="flex items-center gap-1 font-medium text-danger">
                          <Icon name="close" size={16} />
                          {t(`${base}.own`)}
                        </p>
                        <Markdown source={chosen.right} resolveMedia={resolveMedia} />
                      </div>
                    ) : (
                      <p className="px-3 text-sm text-muted">{t(`${base}.none`)}</p>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function MatchReviewInner({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<MatchFields>) {
  const { t } = useTranslation();
  // One seed per display: the answers keep their order.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const rights = useMemo(() => orderRights(fields, createRng(seed)), [fields, seed]);
  // Insertion order is the order of assigning, so Backspace can take back the last one.
  const [assigned, setAssigned] = useState<readonly (readonly [string, string])[]>([]);
  const [active, setActive] = useState(fields.pairs[0]?.id);
  const byLeft: MatchAssignment = useMemo(() => Object.fromEntries(assigned), [assigned]);

  useRevealSignal(revealSignal, () => {
    if (revealed) return;
    const response = { pairs: { ...byLeft } };
    const result = matchType.grade?.(fields, card, response);
    onReveal({ suggested: result?.suggested ?? 'fail', response });
  });

  const box = useRef<HTMLUListElement>(null);
  const free = rights.filter((pair) => !assigned.some(([, r]) => r === pair.id));

  /** What the next layout has to do: move the answer, the focus and the view along. */
  const follow = useRef<{ byKeyboard: boolean; landed?: string; from?: DOMRect } | undefined>(
    undefined,
  );

  function choose(rightId: string, byKeyboard: boolean) {
    if (active === undefined) return;
    const from = box.current
      ?.querySelector(`[data-option="${CSS.escape(rightId)}"]`)
      ?.getBoundingClientRect();
    follow.current = { byKeyboard, landed: active, ...(from ? { from } : {}) };
    const next = [...assigned, [active, rightId] as const];
    setAssigned(next);
    setActive(nextOpen(fields.pairs, Object.fromEntries(next), active));
  }
  /** Opens a term; an answer it already has goes back to the others. */
  function open(leftId: string, byKeyboard: boolean) {
    follow.current = { byKeyboard };
    setAssigned(assigned.filter(([l]) => l !== leftId));
    setActive(leftId);
  }

  useLayoutEffect(() => {
    const step = follow.current;
    follow.current = undefined;
    if (!step || !box.current) return;
    const landed =
      step.landed &&
      box.current.querySelector<HTMLElement>(`[data-joined="${CSS.escape(step.landed)}"]`);
    if (landed && step.from) flyIn(landed, step.from);
    if (step.byKeyboard) {
      // Once all are assigned the focus rests, so Enter checks the card.
      const option = box.current.querySelector<HTMLElement>('[data-option]');
      if (option) option.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    box.current
      .querySelector('[data-state="open"]')
      ?.scrollIntoView?.({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' });
  }, [active, assigned]);

  // Digits pick an answer for the open term, Backspace takes back the last pair.
  function onKey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.repeat || isTyping(e.target) || inOpenMenu(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') {
      const last = assigned.at(-1);
      if (!last) return;
      e.preventDefault();
      open(last[0], true);
    } else if (/^[1-9]$/.test(e.key) && active !== undefined) {
      const option = free[Number(e.key) - 1];
      if (!option) return;
      e.preventDefault();
      choose(option.id, true);
    }
  }
  const latest = useRef(onKey);
  useLayoutEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    if (revealed) return;
    const listener = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [revealed]);

  const total = fields.pairs.length;
  return (
    <div className="flex flex-col gap-4" data-testid="match-card">
      <section aria-label={t('study.front')} className="text-[26px] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      {revealed ? (
        <Result fields={fields} assigned={byLeft} resolveMedia={resolveMedia} />
      ) : (
        <>
          <p role="status" className="text-sm text-muted">
            {assigned.length === 0
              ? t(`${base}.hint`)
              : assigned.length < total
                ? t(`${base}.progress`, { count: assigned.length, total })
                : t(`${base}.complete`)}
          </p>
          <ul ref={box} aria-label={t(`${base}.left`)} className="flex flex-col gap-3">
            {fields.pairs.map((pair) => {
              const chosen = fields.pairs.find((p) => p.id === byLeft[pair.id]);
              const isOpen = active === pair.id;
              const term = <Markdown source={pair.left} resolveMedia={resolveMedia} />;
              return (
                <li
                  key={pair.id}
                  className="ka-match-pair"
                  data-testid="match-left"
                  data-state={isOpen ? 'open' : chosen ? 'joined' : 'idle'}
                >
                  {isOpen ? (
                    <>
                      <div className="ka-match-head">
                        <div className="min-w-0 flex-1">{term}</div>
                      </div>
                      <div
                        role="group"
                        aria-label={t(`${base}.options`, { term: pair.left })}
                        className="ka-match-options"
                      >
                        {free.map((option, i) => (
                          <Tappable
                            key={option.id}
                            onTap={(byKeyboard) => choose(option.id, byKeyboard)}
                            data-option={option.id}
                            data-testid="match-right"
                            className="ka-match-option"
                            {...(i < 9 ? { 'aria-keyshortcuts': String(i + 1) } : {})}
                          >
                            {i < 9 && (
                              <kbd aria-hidden="true" className="ka-key">
                                {i + 1}
                              </kbd>
                            )}
                            <div className="min-w-0 flex-1">
                              <Markdown source={option.right} resolveMedia={resolveMedia} />
                            </div>
                          </Tappable>
                        ))}
                      </div>
                    </>
                  ) : (
                    <Tappable
                      onTap={(byKeyboard) => open(pair.id, byKeyboard)}
                      className={chosen ? 'ka-match-joined' : 'ka-match-head cursor-pointer'}
                    >
                      <span className="sr-only">
                        {t(chosen ? `${base}.unassign` : `${base}.open`)}
                      </span>
                      {chosen ? (
                        <>
                          <div className="min-w-0 flex-1">
                            <div className="ka-match-head">{term}</div>
                            <div
                              className="ka-match-answer"
                              data-joined={pair.id}
                              data-testid="match-assigned"
                            >
                              <Markdown source={chosen.right} resolveMedia={resolveMedia} />
                            </div>
                          </div>
                          <span className="shrink-0 pr-4 text-muted">
                            <Icon name="undo" size={16} />
                          </span>
                        </>
                      ) : (
                        <div className="min-w-0 flex-1">{term}</div>
                      )}
                    </Tappable>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** Review view of the match card: one tap per term and answer; recommends, never rates. */
export function MatchReview(props: ReviewProps<MatchFields>) {
  return <MatchReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
