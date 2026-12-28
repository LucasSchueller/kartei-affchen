import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { applyHighlight, HIGHLIGHT_COLORS, type HighlightColor } from '@kartei/content';
import { Icon } from '@kartei/ui';
import { writeText } from '../card-types/writing/writeText';

/**
 * "Markieren" tool of the Markdown fields: colours the selected text (`:rot[Text]`, ADR 0026),
 * changes the colour of an existing highlight or removes it.
 */
export function HighlightTool({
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

  function apply(color: HighlightColor | null) {
    const area = textareaRef.current;
    // selectionStart/End survive blur, so the last selection of the field is used
    const next = applyHighlight(
      value,
      area?.selectionStart ?? value.length,
      area?.selectionEnd ?? value.length,
      color,
    );
    const write = () => {
      onValue(next.text);
      setOpen(false);
    };
    writeText(area, write, next);
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={t('highlight.button')}
        title={t('highlight.button')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="ka-tool"
      >
        <Icon name="highlighter" size={20} />
        {t('highlight.short')}
      </button>
      {open && (
        <div
          role="group"
          aria-label={t('highlight.title')}
          className="ka-card ka-toolbar__wide flex flex-col gap-3 p-3"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
            button.current?.focus();
          }}
        >
          <p className="text-sm text-secondary">{t('highlight.hint')}</p>
          <div className="flex flex-wrap gap-2">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={t(`highlight.color.${c}`)}
                onClick={() => apply(c)}
                className={`ka-swatch ka-swatch--mark ka-mark-${c}`}
              />
            ))}
            <button
              type="button"
              aria-label={t('highlight.remove')}
              onClick={() => apply(null)}
              className="ka-swatch ka-swatch--none"
            >
              <Icon name="x" size={20} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
