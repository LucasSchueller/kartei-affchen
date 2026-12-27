import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import type { CardFaces } from '@kartei/card-types';
import { useResolveSource } from '../sources/inline';
import { AnswerPanel } from './shared/AnswerPanel';

function Markdown({ html }: { html: string }) {
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

export interface TextFacesReviewProps {
  faces: CardFaces;
  revealed: boolean;
  resolveMedia: (id: string) => string | undefined;
}

/**
 * Default review view: renders `def.faces`; the back only once revealed. A cloze has no separate
 * back: its text already shows the answer inside the gap, repeating it would hide the answer.
 */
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
      revealed && !faces.cloze && faces.back.trim() !== ''
        ? renderMarkdown(faces.back, { resolveMedia, resolveSource })
        : null,
    [faces, revealed, resolveMedia, resolveSource],
  );
  return (
    <div className="flex flex-col gap-4" data-testid="study-card">
      <section aria-label={t('study.front')} className="text-[1.625rem] leading-snug font-semibold">
        <Markdown html={front} />
      </section>
      {back !== null && (
        <AnswerPanel data-testid="study-back">
          <Markdown html={back} />
        </AnswerPanel>
      )}
    </div>
  );
}
