import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { mediaRefs, renderMarkdown } from '@kartei/content';
import { replaceMissingMedia } from '../media/insert';
import { useMediaUrls } from '../media/urls';
import { useResolveSource } from '../sources/inline';

/**
 * Renders Markdown as sanitized HTML (`renderMarkdown` strips unsafe markup). Images
 * (`media:<id>`) are loaded from local storage; a missing blob shows "Bild fehlt".
 */
export function MarkdownPreview({
  source,
  className,
  clozeShown = false,
}: {
  source: string;
  className?: string;
  /** Gaps (`{{c1::…}}`) appear as filled and highlighted text. */
  clozeShown?: boolean;
}) {
  const { t } = useTranslation();
  const ids = useMemo(() => mediaRefs(source), [source]);
  const { resolve, missing, fetching, canFetch } = useMediaUrls(ids);
  const resolveSource = useResolveSource();
  const label = t(canFetch ? 'media.unavailable' : 'media.missing');
  const loadingLabel = t('media.loading');
  const html = useMemo(
    () =>
      renderMarkdown(
        replaceMissingMedia(
          replaceMissingMedia(source, fetching, `_${loadingLabel}_`),
          missing,
          `_${label}_`,
        ),
        {
          resolveMedia: resolve,
          resolveSource,
          ...(clozeShown ? { cloze: { active: 'all' as const, reveal: true } } : {}),
        },
      ),
    [source, missing, fetching, label, loadingLabel, resolve, resolveSource, clozeShown],
  );
  return (
    <div className="ka-reading">
      <div className={`markdown ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
