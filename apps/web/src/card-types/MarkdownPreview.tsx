import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { mediaRefs, renderMarkdown, type RenderOptions } from '@kartei/content';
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
  missingLabel,
  cloze,
}: {
  source: string;
  className?: string;
  /** Instead of "Bild fehlt". */
  missingLabel?: string;
  /** How gaps (`{{c1::…}}`) appear; pass a constant. */
  cloze?: RenderOptions['cloze'];
}) {
  const { t } = useTranslation();
  const ids = useMemo(() => mediaRefs(source), [source]);
  const { resolve, missing, fetching, canFetch } = useMediaUrls(ids);
  const resolveSource = useResolveSource();
  const label = missingLabel ?? t(canFetch ? 'media.unavailable' : 'media.missing');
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
          ...(cloze ? { cloze } : {}),
        },
      ),
    [source, missing, fetching, label, loadingLabel, resolve, resolveSource, cloze],
  );
  return (
    <div className="ka-reading">
      <div className={`markdown ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
