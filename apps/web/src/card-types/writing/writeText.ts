import { flushSync } from 'react-dom';

/**
 * Writes a text from a tool or a key and puts the selection back. At once, not in the next frame:
 * by then another field may have the focus, and what is typed there would replace the selection.
 */
export function writeText(
  area: HTMLTextAreaElement | null,
  write: () => void,
  next: { selStart: number; selEnd: number },
): void {
  flushSync(write);
  area?.focus();
  area?.setSelectionRange(next.selStart, next.selEnd);
}
