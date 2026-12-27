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
import { Markdown } from '../free-text/shared';
import { AnswerPanel } from '../shared/AnswerPanel';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import type { ReviewProps } from '../types';
import { MatchPicker } from './MatchPicker';
import { MatchStatus } from './MatchStatus';

const base = 'cardTypes.match';
type Resolve = ReviewProps<unknown>['resolveMedia'];

/** The solution of the wrong terms; stands below the board, so nothing above it moves. */
function Solution({ pairs, resolveMedia }: { pairs: MatchFields['pairs']; resolveMedia: Resolve }) {
  const { t } = useTranslation();
  return (
    <AnswerPanel label={t(`${base}.solution`)} data-testid="match-solution">
      <dl className="flex flex-col gap-3">
        {pairs.map((pair) => (
          <div key={pair.id}>
            <dt className="font-semibold">
              <Markdown source={pair.left} resolveMedia={resolveMedia} />
            </dt>
            <dd>
              <Markdown source={pair.right} resolveMedia={resolveMedia} />
            </dd>
          </div>
        ))}
      </dl>
    </AnswerPanel>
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

  const wrong = revealed ? (wrongPairs(fields, assigned) ?? []) : undefined;
  return (
    <div className="flex flex-col gap-4" data-testid="match-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
      </section>
      <MatchStatus fields={fields} assigned={assigned} {...(wrong ? { wrong } : {})} />
      <MatchPicker
        fields={fields}
        rights={rights}
        assigned={assigned}
        onAssigned={setAssigned}
        {...(wrong ? { wrong } : {})}
        resolveMedia={resolveMedia}
      />
      {wrong && wrong.length > 0 && (
        <Solution
          pairs={fields.pairs.filter((p) => wrong.includes(p.id))}
          resolveMedia={resolveMedia}
        />
      )}
    </div>
  );
}

/** Review view of the match card: terms and answers joined by lines; recommends, never rates. */
export function MatchReview(props: ReviewProps<MatchFields>) {
  return <MatchReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
