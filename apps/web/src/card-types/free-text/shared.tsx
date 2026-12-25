import { useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import type { FieldIssue } from '@kartei/card-types';
import { MarkdownImageInput } from '../../media/MarkdownImageInput';
import { useResolveSource } from '../../sources/inline';
import { MarkdownPreview } from '../MarkdownPreview';

export function Markdown({
  source,
  resolveMedia,
}: {
  source: string;
  resolveMedia: (id: string) => string | undefined;
}) {
  const resolveSource = useResolveSource();
  const html = useMemo(
    () => renderMarkdown(source, { resolveMedia, resolveSource }),
    [source, resolveMedia, resolveSource],
  );
  // renderMarkdown sanitizes its output, so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Labelled markdown textarea with issues, image input and preview (labels under `i18nBase`). */
export function MarkdownField({
  name,
  i18nBase,
  value,
  onValue,
  issues,
}: {
  name: string;
  i18nBase: string;
  value: string;
  onValue: (value: string) => void;
  issues: readonly FieldIssue[];
}) {
  const { t } = useTranslation();
  const id = useId();
  const ref = useRef(null as HTMLTextAreaElement | null);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {t(`${i18nBase}.${name}`)}
      </label>
      <textarea
        ref={ref}
        id={id}
        rows={3}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        className="ka-input"
        aria-invalid={issues.some((i) => i.path === name) || undefined}
      />
      {issues
        .filter((issue) => issue.path === name)
        .map((issue) => (
          <p key={issue.messageKey} role="alert" className="text-danger">
            {t(issue.messageKey, issue.params ?? {})}
          </p>
        ))}
      <MarkdownImageInput textareaRef={ref} value={value} onValue={onValue} />
      {value.trim() !== '' && (
        <div
          role="group"
          aria-label={t(`${i18nBase}.preview`, { field: t(`${i18nBase}.${name}`) })}
          className="ka-notice p-2"
        >
          <MarkdownPreview source={value} />
        </div>
      )}
    </div>
  );
}
