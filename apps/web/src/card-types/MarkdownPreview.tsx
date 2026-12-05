import { useMemo } from 'react';
import { renderMarkdown } from '@kartei/content';

/** Renders Markdown as sanitized HTML (`renderMarkdown` strips unsafe markup). */
export function MarkdownPreview({ source, className }: { source: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
