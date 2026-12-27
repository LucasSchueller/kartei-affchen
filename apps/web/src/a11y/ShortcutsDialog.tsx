import { useTranslation } from 'react-i18next';
import { ModalScrim } from './ModalScrim';

/** Key caps as shown on a German keyboard; words come from i18n. */
const GROUPS = [
  {
    id: 'study',
    rows: [
      ['reveal', ['space']],
      ['rate', ['1', '2', '3']],
      ['choose', ['←', '→']],
      ['accept', ['enter']],
      ['undo', ['Z']],
      ['edit', ['E']],
      ['mark', ['M']],
      ['suspend', ['S']],
      ['bury', ['B']],
    ],
  },
  {
    id: 'parts',
    rows: [
      ['move', ['↑', '↓']],
      ['open', ['enter']],
      ['option', ['1', '2', '3']],
      ['unassign', ['backspace']],
      ['sort', ['alt', '↑', '↓']],
      ['check', ['ctrl', 'enter']],
    ],
  },
  {
    id: 'write',
    rows: [
      ['bold', ['ctrl', 'B']],
      ['gap', ['ctrl', 'shift', 'C']],
      ['tools', ['alt', 'F10']],
    ],
  },
  {
    id: 'app',
    rows: [
      ['decks', ['G', 'S']],
      ['planning', ['G', 'P']],
      ['stats', ['G', 'T']],
      ['settings', ['G', 'E']],
      ['search', ['/']],
      ['list', ['↑', '↓']],
      ['learn', ['L']],
      ['new', ['N']],
      ['close', ['escape']],
      ['help', ['?']],
    ],
  },
] as const;

const NAMED = new Set(['space', 'enter', 'alt', 'ctrl', 'shift', 'escape', 'backspace']);

/** Overview of all keyboard shortcuts, opened with `?`. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ModalScrim onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="ka-dialog ka-shortcuts"
      >
        {/* Focus starts at the top, or a low window would open scrolled to the button. */}
        <h3 id="shortcuts-title" tabIndex={-1} data-autofocus className="text-lg font-semibold">
          {t('shortcuts.title')}
        </h3>
        {GROUPS.map((group) => (
          <section key={group.id} className="flex flex-col gap-1">
            <h4 className="font-semibold text-secondary">{t(`shortcuts.${group.id}.title`)}</h4>
            <dl>
              {group.rows.map(([id, keys]) => (
                <div key={id} className="flex items-center justify-between gap-4 py-1">
                  <dt>{t(`shortcuts.${group.id}.${id}`)}</dt>
                  <dd className="flex flex-none gap-1 text-secondary">
                    {keys.map((key) => (
                      <kbd key={key} className="ka-key ka-key--always">
                        {NAMED.has(key) ? t(`shortcuts.key.${key}`) : key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <button type="button" onClick={onClose} className="ka-btn ka-btn--secondary self-end">
          {t('common.close')}
        </button>
      </div>
    </ModalScrim>
  );
}
