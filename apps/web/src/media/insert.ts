/** Markdown reference for a media id. */
export function mediaMarkdown(id: string): string {
  return `![](media:${id})`;
}

/**
 * Inserts `text` at the selection of a text field (replacing a selection) and returns the new
 * value plus the caret position behind the inserted text.
 */
export function insertAtCursor(
  value: string,
  selection: { start: number; end: number },
  text: string,
): { value: string; caret: number } {
  const start = Math.min(Math.max(selection.start, 0), value.length);
  const end = Math.min(Math.max(selection.end, start), value.length);
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}

/** Replaces `![alt](media:<id>)` for the given ids with `label` (shown instead of a missing image). */
export function replaceMissingMedia(
  source: string,
  missing: ReadonlySet<string>,
  label: string,
): string {
  if (missing.size === 0) return source;
  return source.replace(/!\[[^\]\n]*\]\(media:([^)\s]+)\)/g, (whole, id: string) =>
    missing.has(id) ? label : whole,
  );
}
