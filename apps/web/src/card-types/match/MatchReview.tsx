import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  matchType,
  orderRights,
  wrongPairs,
  type MatchAssignment,
  type MatchFields,
} from '@kartei/card-types';
import { createRng } from '@kartei/session';
import { Icon } from '@kartei/ui';
import { Markdown } from '../free-text/shared';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import { Tappable } from '../shared/Tappable';
import type { ReviewProps } from '../types';

const base = 'cardTypes.match';
const box = 'min-h-[56px] rounded-[var(--ka-radius-m)] border-2 px-3 py-2';

function without(assigned: MatchAssignment, leftId: string): MatchAssignment {
  return Object.fromEntries(Object.entries(assigned).filter(([l]) => l !== leftId));
}

function LeftText({
  n,
  source,
  resolveMedia,
}: {
  n: number;
  source: string;
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}) {
  return (
    <span className="flex items-start gap-2">
      <span className="font-semibold text-muted">{n}</span>
      <div className="min-w-0 flex-1">
        <Markdown source={source} resolveMedia={resolveMedia} />
      </div>
    </span>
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
  // One seed per display: the right column stays put.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const rights = useMemo(() => orderRights(fields, createRng(seed)), [fields, seed]);
  const [assigned, setAssigned] = useState<MatchAssignment>({});
  const [active, setActive] = useState<string | undefined>(undefined);

  useRevealSignal(revealSignal, () => {
    if (revealed) return;
    const response = { pairs: { ...assigned } };
    const result = matchType.grade?.(fields, card, response);
    onReveal({ suggested: result?.suggested ?? 'fail', response });
  });

  /** Number of the left row, shown on both sides of an assignment. */
  const numberOf = (leftId: string) => fields.pairs.findIndex((p) => p.id === leftId) + 1;
  const leftOfRight = (rightId: string) =>
    Object.keys(assigned).find((l) => assigned[l] === rightId);

  function chooseRight(rightId: string) {
    if (active === undefined) return;
    // A right side belongs to one left side at a time.
    const holder = leftOfRight(rightId);
    const rest = holder === undefined ? assigned : without(assigned, holder);
    setAssigned({ ...rest, [active]: rightId });
    setActive(undefined);
  }

  const wrong = revealed ? (wrongPairs(fields, assigned) ?? []) : [];

  return (
    <div className="flex flex-col gap-4" data-testid="match-card">
      <section aria-label={t('study.front')} className="text-[26px] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      {!revealed && <p className="text-sm text-muted">{t(`${base}.hint`)}</p>}
      <div className={revealed ? 'flex flex-col gap-2' : 'grid grid-cols-2 gap-3'}>
        <ul aria-label={t(`${base}.left`)} className="flex flex-col gap-2">
          {fields.pairs.map((pair, i) => {
            const chosen = fields.pairs.find((p) => p.id === assigned[pair.id]);
            const bad = wrong.includes(pair.id);
            const tone = revealed
              ? bad
                ? 'border-danger bg-danger-soft'
                : 'border-success bg-success-soft'
              : active === pair.id
                ? 'border-primary bg-primary-soft'
                : 'border-line';
            return (
              <li key={pair.id} className="flex flex-col gap-1" data-testid="match-left">
                {revealed ? (
                  <div
                    data-state={bad ? 'wrong' : 'right'}
                    data-testid="match-result"
                    className={`${box} ${tone} flex flex-col gap-1`}
                  >
                    <LeftText n={i + 1} source={pair.left} resolveMedia={resolveMedia} />
                    <span className="flex items-center gap-1 text-sm font-medium">
                      <Icon name={bad ? 'circleX' : 'circleCheck'} size={16} />
                      {t(bad ? `${base}.wrong` : `${base}.right`)}
                    </span>
                    <div className="text-sm text-secondary">
                      {chosen ? (
                        <Markdown source={chosen.right} resolveMedia={resolveMedia} />
                      ) : (
                        t(`${base}.none`)
                      )}
                    </div>
                    {bad && (
                      <div className="flex gap-1" data-testid="match-solution">
                        <span className="font-medium">{t(`${base}.solution`)}</span>
                        <Markdown source={pair.right} resolveMedia={resolveMedia} />
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <Tappable
                      onTap={() => setActive(active === pair.id ? undefined : pair.id)}
                      aria-pressed={active === pair.id}
                      className={`${box} ${tone} cursor-pointer`}
                    >
                      <LeftText n={i + 1} source={pair.left} resolveMedia={resolveMedia} />
                    </Tappable>
                    {chosen && (
                      <div
                        data-testid="match-assigned"
                        className="flex items-center gap-2 rounded-[var(--ka-radius-s)] bg-primary-soft py-1 pr-1 pl-3"
                      >
                        <div className="min-w-0 flex-1">
                          <Markdown source={chosen.right} resolveMedia={resolveMedia} />
                        </div>
                        <button
                          type="button"
                          className="ka-btn ka-btn--secondary ka-btn--icon"
                          aria-label={t(`${base}.unassign`, { n: i + 1 })}
                          onClick={() => setAssigned(without(assigned, pair.id))}
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {!revealed && (
          <ul aria-label={t(`${base}.rightColumn`)} className="flex flex-col gap-2">
            {rights.map((pair) => {
              const holder = leftOfRight(pair.id);
              return (
                <li key={pair.id}>
                  <Tappable
                    onTap={() => chooseRight(pair.id)}
                    disabled={active === undefined}
                    data-testid="match-right"
                    className={`${box} flex cursor-pointer items-start gap-2 ${
                      holder === undefined ? 'border-line' : 'border-primary'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <Markdown source={pair.right} resolveMedia={resolveMedia} />
                    </div>
                    {holder !== undefined && (
                      <span className="text-sm font-semibold text-muted">
                        <span className="sr-only">{t(`${base}.assignedTo`)}</span>
                        {numberOf(holder)}
                      </span>
                    )}
                  </Tappable>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Review view of the match card: tap left, then right; recommends, never rates. */
export function MatchReview(props: ReviewProps<MatchFields>) {
  return <MatchReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
