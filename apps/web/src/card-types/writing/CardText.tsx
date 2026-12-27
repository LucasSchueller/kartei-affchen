import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import type { FieldIssue } from '@kartei/card-types';
import { MarkdownImageInput } from '../../media/MarkdownImageInput';
import { MarkdownPreview } from '../MarkdownPreview';
import { Issues } from '../shared/Issues';
import { useDesk } from './desk';
import { toggleBold } from './format';
import { FormatTools } from './FormatTools';
import { pieces } from './syntax';

/** One object for all renders, so the preview is not rendered anew each time. */
const ALL_FILLED = { active: 'all', reveal: true } as const;

export interface CardTextProps {
  /** Name for screen readers. */
  label: string;
  /** Shown while empty; the label if missing. */
  placeholder?: string;
  value: string;
  onValue: (value: string) => void;
  issues: readonly FieldIssue[];
  /** Path of the field in the issues. */
  path: string;
  /** Size of the text on the card. */
  look?: 'question' | 'answer' | 'small' | 'strong';
  /** One line only: line breaks become spaces. */
  single?: boolean;
  /** The card shows these characters as they are, without any formatting. */
  plain?: boolean;
  /** More tools in front of the usual ones; they get the text field. */
  extraTools?: (area: RefObject<HTMLTextAreaElement | null>) => ReactNode;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>, area: HTMLTextAreaElement) => void;
  /** Shows gaps filled and highlighted. */
  cloze?: boolean;
  testId?: string;
  describedBy?: string;
}

/**
 * Text written directly on the card. At rest it looks like the finished card; once it has the
 * focus it shows its source with pale marks. The real text field always lies on top, so tapping,
 * selecting, dictation and screen readers work as in any other field.
 */
export function CardText({
  label,
  placeholder,
  value,
  onValue,
  issues,
  path,
  look = 'answer',
  single = false,
  plain = false,
  extraTools,
  onKeyDown,
  cloze = false,
  testId,
  describedBy,
}: CardTextProps) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const desk = useDesk();
  // An image may be ready long after it was chosen: it must not bring back older fields.
  const latest = useRef(onValue);
  latest.current = onValue;
  const change = useCallback((next: string) => latest.current(next), []);
  const [alone, setAlone] = useState(false);
  const active = desk && !plain ? desk.active === id : alone;
  // A deleted row takes its text along, and with it the tools.
  const setActive = desk?.setActive;
  useEffect(
    () => () => setActive?.((current) => (current === id ? null : current)),
    [setActive, id],
  );
  const invalid = issues.some((i) => i.path === path);
  const parts = useMemo(
    () => (plain ? [{ kind: 'text' as const, text: value, color: undefined }] : pieces(value)),
    [value, plain],
  );
  const bar = () => {
    if (plain) return null;
    return (
      <div
        className="ka-writing-tools"
        onKeyDown={(e) => {
          if (e.key === 'Escape') area.current?.focus();
        }}
      >
        {extraTools && <div className="ka-toolbar">{extraTools(area)}</div>}
        <FormatTools area={area} onValue={change} />
        <MarkdownImageInput textareaRef={area} value={value} onValue={change} />
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-1">
      <div
        className="ka-write ka-reading"
        data-write=""
        data-look={look}
        data-active={active || undefined}
      >
        {active || plain || value.trim() === '' ? (
          <div aria-hidden="true" className="ka-write__source">
            {value === '' && <span className="ka-write__hint">{placeholder ?? label}</span>}
            {parts.map((part, i) => (
              <span
                key={i}
                data-kind={part.kind}
                className={part.color ? `ka-mark-${part.color}` : undefined}
              >
                {part.text}
              </span>
            ))}
            {/* Keeps the height of an empty last line. */}
            {'\u200b'}
          </div>
        ) : (
          <div aria-hidden="true" className="ka-write__card" data-testid={testId}>
            <MarkdownPreview source={value} {...(cloze ? { cloze: ALL_FILLED } : {})} />
          </div>
        )}
        <textarea
          ref={area}
          rows={1}
          value={value}
          aria-label={label}
          aria-keyshortcuts={plain ? undefined : 'Alt+F10'}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) =>
            onValue(single ? e.target.value.replace(/\s*\n\s*/g, ' ') : e.target.value)
          }
          onFocus={() => {
            if (desk) desk.setActive(plain ? null : id);
            if (!desk || plain) setAlone(true);
          }}
          // Without tools nothing can take the focus away for a moment.
          onBlur={() => plain && setAlone(false)}
          onKeyDown={(e) => {
            if (single && e.key === 'Enter') e.preventDefault();
            // The tools are far away in the tab order; this is the usual key of editors for them.
            if (e.key === 'F10' && e.altKey) {
              e.preventDefault();
              desk?.tools?.querySelector('button')?.focus();
            }
            if (!plain && e.key === 'b' && (e.ctrlKey || e.metaKey) && area.current) {
              e.preventDefault();
              const { value: text, selectionStart, selectionEnd } = area.current;
              const next = toggleBold(text, selectionStart, selectionEnd);
              onValue(next.text);
              requestAnimationFrame(() =>
                area.current?.setSelectionRange(next.selStart, next.selEnd),
              );
            }
            if (area.current) onKeyDown?.(e, area.current);
          }}
          className="ka-write__area"
        />
      </div>
      <Issues issues={issues} path={path} />
      {!desk && bar()}
      {desk?.tools && active && createPortal(bar(), desk.tools)}
    </div>
  );
}
