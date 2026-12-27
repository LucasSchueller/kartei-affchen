import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { tableTargetRow, type TableFields } from '@kartei/card-types';
import { Markdown } from '../free-text/shared';
import { MarkRow } from '../shared/MarkRow';
import { useInstanceKey, useRevealSignal } from '../shared/reviewHooks';
import { Tappable } from '../shared/Tappable';
import { useExploreMarks } from '../shared/useExploreMarks';
import type { ReviewProps } from '../types';

const base = 'cardTypes.table';

function Title({
  fields,
  resolveMedia,
}: Pick<ReviewProps<TableFields>, 'fields' | 'resolveMedia'>) {
  const { t } = useTranslation();
  return (
    <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
      <Markdown source={fields.title} resolveMedia={resolveMedia} />
    </section>
  );
}

function ExploreTable(props: ReviewProps<TableFields>) {
  const { fields, previousFailedSubItems, resolveMedia } = props;
  const { t } = useTranslation();
  const ids = useMemo(() => fields.rows.map((r) => r.id), [fields]);
  const { state, tap } = useExploreMarks(ids, props);
  return (
    <div className="flex flex-col gap-4" data-testid="table-card">
      <Title fields={fields} resolveMedia={resolveMedia} />
      <p className="text-sm text-muted">{t('cardTypes.marks.hint')}</p>
      <div className="flex flex-col gap-2">
        {fields.rows.map((row) => (
          <MarkRow
            key={row.id}
            head={<Markdown source={row.label} resolveMedia={resolveMedia} />}
            open={state.revealed.includes(row.id)}
            failed={state.failed.includes(row.id)}
            previous={previousFailedSubItems.includes(row.id)}
            onTap={() => tap(row.id)}
          >
            <Markdown source={row.value} resolveMedia={resolveMedia} />
          </MarkRow>
        ))}
      </div>
    </div>
  );
}

function RowTable({
  fields,
  card,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<TableFields>) {
  const { t } = useTranslation();
  const target = tableTargetRow(fields, card);
  useRevealSignal(revealSignal, () => {
    if (!revealed) onReveal();
  });
  return (
    <div className="flex flex-col gap-4" data-testid="table-card">
      <Title fields={fields} resolveMedia={resolveMedia} />
      <dl className="flex flex-col gap-2">
        {fields.rows.map((row) => {
          const asked = row.id === target?.id;
          return (
            <div
              key={row.id}
              data-testid="table-row"
              data-asked={asked || undefined}
              className={`flex min-h-[56px] items-center gap-3 rounded-[var(--ka-radius-m)] border-2 px-4 py-2 ${
                asked ? (revealed ? 'border-success' : 'border-primary') : 'border-line-subtle'
              }`}
            >
              <dt className="w-1/3 shrink-0 font-semibold break-words">
                <Markdown source={row.label} resolveMedia={resolveMedia} />
              </dt>
              <dd className="min-w-0 flex-1">
                {asked && !revealed ? (
                  <Tappable
                    onTap={() => onReveal()}
                    className="flex min-h-[44px] cursor-pointer items-center justify-center rounded-[var(--ka-radius-s)] bg-primary-soft"
                  >
                    <span aria-hidden="true">{'?'}</span>
                    <span className="sr-only">{t(`${base}.asked`)}</span>
                  </Tappable>
                ) : (
                  <div
                    className={asked ? 'ka-solution text-lg font-semibold' : undefined}
                    data-answer={asked ? '' : undefined}
                  >
                    <Markdown source={row.value} resolveMedia={resolveMedia} />
                  </div>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** Review view of the fact table: explore all rows, or one asked row among visible ones. */
export function TableReview(props: ReviewProps<TableFields>) {
  const key = useInstanceKey(props.fields, props.card.key);
  return props.card.key === 'all' ? (
    <ExploreTable key={key} {...props} />
  ) : (
    <RowTable key={key} {...props} />
  );
}
