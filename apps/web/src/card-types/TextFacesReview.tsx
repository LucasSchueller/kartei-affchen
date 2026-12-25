import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import type { CardFaces } from '@kartei/card-types';
import { useResolveSource } from '../sources/inline';

function Markdown({ html }: { html: string }) {
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

export interface TextFacesReviewProps {
  faces: CardFaces;
  revealed: boolean;
  resolveMedia: (id: string) => string | undefined;
}

/** Default review view: renders `def.faces`; the back only once revealed. */
export function TextFacesReview({ faces, revealed, resolveMedia }: TextFacesReviewProps) {
  const { t } = useTranslation();
  const resolveSource = useResolveSource();
  const front = useMemo(
    () =>
      renderMarkdown(faces.front, {
        resolveMedia,
        resolveSource,
        ...(faces.cloze ? { cloze: { active: faces.cloze.active, reveal: revealed } } : {}),
      }),
    [faces, revealed, resolveMedia, resolveSource],
  );
  const back = useMemo(
    () =>
      revealed && faces.back.trim() !== ''
        ? renderMarkdown(faces.back, {
            resolveMedia,
            resolveSource,
            ...(faces.cloze ? { cloze: { active: faces.cloze.active, reveal: true } } : {}),
          })
        : null,
    [faces, revealed, resolveMedia, resolveSource],
  );
  return (
    <div className="flex flex-col gap-4" data-testid="study-card">
      <section aria-label={t('study.front')} className="text-[26px] leading-snug font-semibold">
        <Markdown html={front} />
      </section>
      {back !== null && (
        <section
          aria-label={t('study.back')}
          className="ka-reveal border-t border-line pt-4 text-secondary"
          data-testid="study-back"
        >
          <Markdown html={back} />
        </section>
      )}
    </div>
  );
}
