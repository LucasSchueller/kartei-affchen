import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchAssignment, MatchFields, MatchPair } from '@kartei/card-types';
import { Icon, motion } from '@kartei/ui';
import { inOpenMenu, isTyping } from '../../a11y/keys';
import { motionAllowed } from '../../theme/motionAllowed';
import { Markdown } from '../free-text/shared';
import { Tappable } from '../shared/Tappable';
import type { ReviewProps } from '../types';
import './match.css';

const base = 'cardTypes.match';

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

export interface MatchPickerProps {
  fields: MatchFields;
  /** The answers in the order they are offered; must stay the same while assigning. */
  rights: readonly MatchPair[];
  assigned: MatchAssignment;
  onAssigned: (assigned: MatchAssignment) => void;
  /** Shown once every term has an answer. */
  completeText: string;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}

/**
 * Joins terms and answers with one tap per pair. Shared by the study view and the mock exam, so it
 * never tells whether a pair is right.
 */
export function MatchPicker({
  fields,
  rights,
  assigned,
  onAssigned,
  completeText,
  resolveMedia,
}: MatchPickerProps) {
  const { t } = useTranslation();
  // Coming back to a question of the exam, some or all terms have their answer already.
  const [active, setActive] = useState(
    () => fields.pairs.find((p) => assigned[p.id] === undefined)?.id,
  );
  const termId = useId();
  const box = useRef<HTMLUListElement>(null);
  /** Terms in the order they were assigned, so Backspace can take back the last one. */
  const history = useRef(Object.keys(assigned));
  const free = rights.filter((pair) => !Object.values(assigned).includes(pair.id));

  /** What the next layout has to do: move the answer, the focus and the view along. */
  const follow = useRef<{ moveFocus: boolean; landed?: string; from?: DOMRect } | undefined>(
    undefined,
  );

  function choose(rightId: string, moveFocus: boolean) {
    if (active === undefined) return;
    const from = box.current
      ?.querySelector(`[data-option="${CSS.escape(rightId)}"]`)
      ?.getBoundingClientRect();
    follow.current = { moveFocus, landed: active, ...(from ? { from } : {}) };
    const next = { ...assigned, [active]: rightId };
    history.current = [...history.current, active];
    onAssigned(next);
    setActive(nextOpen(fields.pairs, next, active));
  }
  /** Opens a term; an answer it already has goes back to the others. */
  function open(leftId: string, moveFocus: boolean) {
    follow.current = { moveFocus };
    if (assigned[leftId] !== undefined) {
      history.current = history.current.filter((l) => l !== leftId);
      onAssigned(Object.fromEntries(Object.entries(assigned).filter(([l]) => l !== leftId)));
    }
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
    if (step.moveFocus) {
      // Once all are assigned the focus rests, so Enter does the main action of the page.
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
    // The question before handing in is no modal dialog, so the keys rest while it is open.
    if (document.querySelector('[role="alertdialog"]')) return;
    if (e.key === 'Backspace') {
      const last = history.current.at(-1);
      if (last === undefined) return;
      e.preventDefault();
      open(last, true);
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
    const listener = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const total = fields.pairs.length;
  const count = total - fields.pairs.filter((p) => assigned[p.id] === undefined).length;
  return (
    <>
      <p role="status" className="text-sm text-muted">
        {count === 0
          ? t(`${base}.hint`)
          : count < total
            ? t(`${base}.progress`, { count, total })
            : completeText}
      </p>
      <ul ref={box} aria-label={t(`${base}.left`)} className="flex flex-col gap-3">
        {fields.pairs.map((pair) => {
          const term = <Markdown source={pair.left} resolveMedia={resolveMedia} />;
          const chosen = fields.pairs.find((p) => p.id === assigned[pair.id]);
          const isOpen = active === pair.id;
          return (
            <li
              key={pair.id}
              className="ka-match-pair"
              data-testid="match-left"
              data-state={isOpen ? 'open' : chosen ? 'joined' : 'idle'}
            >
              {isOpen ? (
                <>
                  <div className="ka-match-head" id={termId}>
                    <div className="min-w-0 flex-1">{term}</div>
                  </div>
                  <div role="group" aria-labelledby={termId} className="ka-match-options">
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
                  <span className="sr-only">{t(chosen ? `${base}.unassign` : `${base}.open`)}</span>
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
  );
}
