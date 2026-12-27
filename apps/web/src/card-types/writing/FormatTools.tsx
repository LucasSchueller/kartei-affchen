import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { toggleBold, toggleList, type TextEdit } from './format';

const TOOLS = [
  { key: 'bold', icon: 'bold', edit: toggleBold },
  { key: 'list', icon: 'list', edit: toggleList },
] as const;

/** Bold and list for the text that is being written. */
export function FormatTools({
  area,
  onValue,
}: {
  area: RefObject<HTMLTextAreaElement | null>;
  onValue: (value: string) => void;
}) {
  const { t } = useTranslation();
  function apply(edit: (text: string, start: number, end: number) => TextEdit) {
    const el = area.current;
    if (!el) return;
    const next = edit(el.value, el.selectionStart, el.selectionEnd);
    onValue(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.selStart, next.selEnd);
    });
  }
  return (
    <div role="group" aria-label={t('note.format.label')} className="ka-toolbar">
      {TOOLS.map(({ key, icon, edit }) => (
        <button
          key={key}
          type="button"
          aria-label={t(`note.format.${key}`)}
          title={t(`note.format.${key}`)}
          onClick={() => apply(edit)}
          className="ka-tool"
        >
          <Icon name={icon} size={20} />
          {t(`note.format.${key}`)}
        </button>
      ))}
    </div>
  );
}
