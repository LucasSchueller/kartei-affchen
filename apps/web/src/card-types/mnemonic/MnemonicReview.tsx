import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { MnemonicFields } from '@kartei/card-types';
import { Markdown } from '../free-text/shared';
import { MarkRow } from '../shared/MarkRow';
import { useInstanceKey } from '../shared/reviewHooks';
import { useExploreMarks } from '../shared/useExploreMarks';
import type { ReviewProps } from '../types';

function MnemonicReviewInner(props: ReviewProps<MnemonicFields>) {
  const { fields, previousFailedSubItems, resolveMedia } = props;
  const { t } = useTranslation();
  const ids = useMemo(() => fields.letters.map((l) => l.id), [fields]);
  const { state, tap } = useExploreMarks(ids, props);
  return (
    <div className="flex flex-col gap-4" data-testid="mnemonic-card">
      <section aria-label={t('study.front')} className="flex flex-col gap-2">
        <p className="text-[32px] leading-snug font-semibold tracking-widest break-words">
          {fields.word}
        </p>
        {fields.prompt.trim() !== '' && (
          <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
        )}
      </section>
      <p className="text-sm text-muted">{t('cardTypes.marks.hint')}</p>
      <div className="flex flex-col gap-2">
        {fields.letters.map((l) => (
          <MarkRow
            key={l.id}
            head={<span className="text-2xl">{l.letter}</span>}
            open={state.revealed.includes(l.id)}
            failed={state.failed.includes(l.id)}
            previous={previousFailedSubItems.includes(l.id)}
            onTap={() => tap(l.id)}
          >
            <Markdown source={l.meaning} resolveMedia={resolveMedia} />
          </MarkRow>
        ))}
      </div>
    </div>
  );
}

/** Review view of the mnemonic: uncover the word letter by letter and mark gaps. */
export function MnemonicReview(props: ReviewProps<MnemonicFields>) {
  return <MnemonicReviewInner key={useInstanceKey(props.fields, props.card.key)} {...props} />;
}
