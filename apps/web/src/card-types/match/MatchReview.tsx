import { useMemo, useState, type CSSProperties } from 'react';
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
import { Mascot } from '../../theme/mascot';
import { Markdown } from '../free-text/shared';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import type { ReviewProps } from '../types';
import { MatchPicker } from './MatchPicker';
import './match.css';

const base = 'cardTypes.match';
type Resolve = ReviewProps<unknown>['resolveMedia'];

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
  const [assigned, setAssigned] = useState<MatchAssignment>({});

  useRevealSignal(revealSignal, () => {
    if (revealed) return;
    const response = { pairs: { ...assigned } };
    const result = matchType.grade?.(fields, card, response);
    onReveal({ suggested: result?.suggested ?? 'fail', response });
  });

  return (
    <div className="flex flex-col gap-4" data-testid="match-card">
      <section aria-label={t('study.front')} className="text-[26px] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      {revealed ? (
        <Result fields={fields} assigned={assigned} resolveMedia={resolveMedia} />
      ) : (
        <MatchPicker
          fields={fields}
          rights={rights}
          assigned={assigned}
          onAssigned={setAssigned}
          completeText={t(`${base}.complete`)}
          resolveMedia={resolveMedia}
        />
      )}
    </div>
  );
}

/** Review view of the match card: one tap per term and answer; recommends, never rates. */
export function MatchReview(props: ReviewProps<MatchFields>) {
  return <MatchReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
