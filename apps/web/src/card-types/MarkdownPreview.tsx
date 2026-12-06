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
export function MarkdownPreview({ source, className }: { source: string; className?: string }) {
  const { t } = useTranslation();
  const ids = useMemo(() => mediaRefs(source), [source]);
  const { resolve, missing } = useMediaUrls(ids);
  const resolveSource = useResolveSource();
  const label = t('media.missing');
  const html = useMemo(
    () =>
      renderMarkdown(replaceMissingMedia(source, missing, `_${label}_`), {
        resolveMedia: resolve,
        resolveSource,
      }),
    [source, missing, label, resolve, resolveSource],
  );
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
