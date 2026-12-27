import { useTranslation } from 'react-i18next';
import type { MatchAssignment, MatchFields } from '@kartei/card-types';
import { Mascot } from '../../theme/mascot';

const base = 'cardTypes.match';

/** One sentence above the board: what to do, how far it is, and the result after checking. */
export function MatchStatus({
  fields,
  assigned,
  wrong,
  exam = false,
}: {
  fields: MatchFields;
  assigned: MatchAssignment;
  wrong?: readonly string[];
  /** In the mock exam there is nothing to check yet. */
  exam?: boolean;
}) {
  const { t } = useTranslation();
  const total = fields.pairs.length;
  const count = Object.keys(assigned).length;
  return (
    <div className="ka-match-status" data-testid="match-status">
      {wrong && <Mascot mood={wrong.length === 0 ? 'joy' : 'encourage'} size={48} />}
      <p role="status" className={wrong ? 'text-lg font-semibold' : 'text-sm text-muted'}>
        {wrong
          ? wrong.length === 0
            ? t(`${base}.allRight`)
            : t(`${base}.someRight`, { count: total - wrong.length, total })
          : count === 0
            ? t(`${base}.hint`)
            : count < total || exam
              ? t(`${base}.progress`, { count, total })
              : t(`${base}.complete`)}
      </p>
    </div>
  );
}
