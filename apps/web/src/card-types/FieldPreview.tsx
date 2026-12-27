import { isFormatted } from './isFormatted';
import { MarkdownPreview } from './MarkdownPreview';

/** Rendered text below its field. Plain text is not repeated, the field already shows it. */
export function FieldPreview({
  source,
  label,
  testId,
}: {
  source: string;
  label: string;
  testId?: string;
}) {
  if (source.trim() === '' || !isFormatted(source)) return null;
  return (
    <div role="group" aria-label={label} data-testid={testId} className="ka-notice p-2">
      <MarkdownPreview source={source} />
    </div>
  );
}
