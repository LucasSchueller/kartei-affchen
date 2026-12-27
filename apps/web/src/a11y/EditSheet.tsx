import { useId, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { ModalScrim } from './ModalScrim';

/**
 * The one frame for editing something (docs/design.md): close on the left, what is edited in the
 * middle, save on the right. On phones it comes up from the bottom.
 */
export function EditSheet({
  title,
  busy = false,
  canSave = true,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  busy?: boolean;
  canSave?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave && !busy) onSubmit();
  };
  return (
    <ModalScrim onClose={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        noValidate
        onSubmit={submit}
        className="ka-dialog ka-sheet ka-edit-sheet"
      >
        <div className="ka-edit-sheet__bar">
          <button
            type="button"
            onClick={onClose}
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
      </form>
    </ModalScrim>
  );
}
