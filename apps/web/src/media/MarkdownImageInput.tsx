import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { ImageInput } from './ImageInput';
import type { IngestDeps } from './ingest';
import { GlossaryRefTool } from '../glossary/GlossaryRefTool';
import { HighlightTool } from '../highlight/HighlightTool';
import { insertAtCursor, mediaMarkdown } from './insert';

/**
 * Tools of a Markdown text field: "insert image" adds an image reference at the cursor position,
 * "Markieren" highlights the selection, "Glossar-Verweis" adds a glossary reference there.
 */
export function MarkdownImageInput({
  textareaRef,
  value,
  onValue,
  deps,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValue: (value: string) => void;
  /** Replaceable encoder (tests). */
  deps?: IngestDeps;
}) {
  const { t } = useTranslation();
  // Processing is asynchronous: apply the insertion to the text as it is when the image is ready.
  const latest = useRef(value);
  latest.current = value;
  const change = useRef(onValue);
  change.current = onValue;
  return (
    <div role="group" aria-label={t('media.tools')} className="ka-toolbar">
      <ImageInput
        compact
        pasteTarget={textareaRef}
        {...(deps ? { deps } : {})}
        onImage={(media) => {
          const area = textareaRef.current;
          // The field was closed meanwhile: writing its old text back would undo newer input.
          if (textareaRef.current === null) return;
          // The field may hold newer text than this tool, which can be gone by now.
          const current = area?.isConnected ? area.value : latest.current;
          const at = area
            ? { start: area.selectionStart, end: area.selectionEnd }
            : { start: current.length, end: current.length };
          const next = insertAtCursor(current, at, mediaMarkdown(media.id));
          change.current(next.value);
          requestAnimationFrame(() => {
            area?.focus();
            area?.setSelectionRange(next.caret, next.caret);
          });
        }}
      />
      <HighlightTool textareaRef={textareaRef} value={value} onValue={onValue} />
      <GlossaryRefTool textareaRef={textareaRef} value={value} onValue={onValue} />
    </div>
  );
}
