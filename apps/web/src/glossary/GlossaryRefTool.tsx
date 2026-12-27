import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { insertAtCursor } from '../media/insert';
import { useLive } from '../store/useLive';
import { entryMatches } from './form';

/** `[[g:<id>|Text]]` with a text the reference syntax can carry. */
export function glossaryRefMarkdown(entryId: string, text: string): string {
  const label = text
    .replace(/[[\]|\n\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `[[g:${entryId}|${label}]]`;
}

function Picker({
  onPick,
  onClose,
}: {
  onPick: (entryId: string, term: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const entries = useLive((s) => s.glossaryEntries.list(), []);
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => input.current?.focus(), []);
  const all = entries.status === 'ready' ? entries.value : [];
  const found = all
    .filter((e) => entryMatches(e, query))
    .sort((a, b) => a.term.localeCompare(b.term, 'de'))
    .slice(0, 8);
  return (
    <div
      role="group"
      aria-label={t('glossary.refTool.title')}
      className="ka-card ka-toolbar__wide flex flex-col gap-2 p-3"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <label htmlFor={id} className="font-medium">
        {t('glossary.refTool.search')}
      </label>
      <input
        id={id}
        ref={input}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // Enter must not submit the note form.
          if (e.key === 'Enter') {
            e.preventDefault();
            const first = found[0];
            if (first) onPick(first.id, first.term);
          }
        }}
        className="ka-input"
      />
      {entries.status === 'ready' && found.length === 0 && (
        <p className="text-secondary">{t('glossary.refTool.none')}</p>
      )}
      <ul className="flex flex-col gap-1">
        {found.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onPick(e.id, e.term)}
              className="ka-btn ka-btn--secondary w-full justify-start"
            >
              {e.term}
              {e.latin ? ` · ${e.latin}` : ''}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Glossar-Verweis" tool of the Markdown fields: search an entry and insert `[[g:<id>|Text]]` at
 * the cursor (the selected text becomes the link text, otherwise the term).
 */
export function GlossaryRefTool({
  textareaRef,
  value,
  onValue,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onValue: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef(value);
  latest.current = value;
  // The selection survives blur, but is remembered when the picker opens for safety.
  const selection = useRef({ start: value.length, end: value.length });

  function openPicker() {
    const area = textareaRef.current;
    selection.current = area
      ? { start: area.selectionStart, end: area.selectionEnd }
      : { start: value.length, end: value.length };
    setOpen(true);
  }

  function pick(entryId: string, term: string) {
    const current = latest.current;
    const { start, end } = selection.current;
    const selected = current.slice(start, end).trim();
    const next = insertAtCursor(
      current,
      selection.current,
      glossaryRefMarkdown(entryId, selected === '' ? term : selected),
    );
    onValue(next.value);
    setOpen(false);
    requestAnimationFrame(() => {
      const area = textareaRef.current;
      area?.focus();
      area?.setSelectionRange(next.caret, next.caret);
    });
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={t('glossary.refTool.button')}
        title={t('glossary.refTool.button')}
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}
        className="ka-tool"
      >
        <Icon name="bookOpen" size={20} />
        {t('glossary.refTool.short')}
      </button>
      {open && (
        <Picker
          onPick={pick}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
