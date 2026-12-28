import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { DiscardQuestion } from './DiscardQuestion';
import { LeaveQuestion } from './LeaveQuestion';
import { ModalScrim } from './ModalScrim';

export interface EditSheetProps {
  title: string;
  /** Saving is under way: no second submit. */
  busy?: boolean;
  canSave?: boolean;
  /** Changes that are no typing (a color, an icon); typing is noticed by the sheet itself. */
  changed?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  /** Deleting sits at the very end; missing for something new. */
  onDelete?: (() => void) | undefined;
  deleteLabel?: string;
  children: ReactNode;
}

/**
 * The one frame for editing something (docs/design.md): close on the left, what is edited in the
 * middle, save on the right, delete at the end. On phones it comes up from the bottom. Closing
 * asks first if something was changed, and so does leaving the page (back button, back swipe).
 */
export function EditSheet({
  title,
  busy = false,
  canSave = true,
  changed = false,
  onClose,
  onSubmit,
  onDelete,
  deleteLabel,
  children,
}: EditSheetProps) {
  const { t } = useTranslation();
  const id = useId();
  const [typed, setTyped] = useState(false);
  const [asking, setAsking] = useState(false);
  // Renders again when the same message stays after another attempt.
  const [, setAttempts] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  /** The next message that shows up belongs to the last attempt to save. */
  const attempted = useRef(false);
  const isNew = !onDelete;
  // Something new starts with typing; an existing thing is often only looked at.
  useEffect(() => {
    if (isNew) {
      form.current
        ?.querySelector<HTMLElement>('[data-autofocus], input:not([type="hidden"]), textarea')
        ?.focus();
    }
    // Only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // "Speichern" sits at the top, a message may be far below it.
  useEffect(() => {
    if (!attempted.current) return;
    const alert = form.current?.querySelector('[role="alert"]');
    if (!alert) return;
    attempted.current = false;
    alert.scrollIntoView?.({ block: 'center' });
  });
  const unsaved = typed || changed;
  const close = () => (unsaved ? setAsking(true) : onClose());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave || busy) return;
    attempted.current = true;
    setAttempts((n) => n + 1);
    onSubmit();
  };
  return (
    <ModalScrim onClose={close}>
      <form
        ref={form}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        noValidate
        onSubmit={submit}
        onChange={(e) => {
          // React also reports inputs of dialogs opened from here, like the search for an icon.
          if (e.currentTarget.contains(e.target)) setTyped(true);
        }}
        className="ka-dialog ka-sheet ka-edit-sheet"
      >
        <div className="ka-edit-sheet__bar">
          <button
            type="button"
            onClick={close}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
            className="ka-btn ka-btn--quiet ka-btn--icon"
          >
            <Icon name="close" />
          </button>
          <h2 id={id} className="min-w-0 flex-1 truncate text-center font-semibold">
            {title}
          </h2>
          <button type="submit" disabled={busy || !canSave} className="ka-btn ka-btn--primary">
            {t('common.save')}
          </button>
        </div>
        {children}
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="ka-action ka-action--danger self-start"
          >
            <Icon name="trash" size={20} />
            {deleteLabel}
          </button>
        )}
      </form>
      {unsaved && (
        // Only one question at a time, also when someone swipes back while the first one is open.
        <LeaveQuestion hasUnsaved={() => true} onStay={() => setAsking(false)}>
          {asking && <DiscardQuestion onStay={() => setAsking(false)} onDiscard={onClose} />}
        </LeaveQuestion>
      )}
    </ModalScrim>
  );
}
