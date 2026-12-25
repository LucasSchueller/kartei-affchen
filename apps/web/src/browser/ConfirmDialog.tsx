import { useTranslation } from 'react-i18next';
import { Dialog } from '@kartei/ui';
import { useDialogFocus } from '../a11y/useDialogFocus';

interface Props {
  title: string;
  body: string;
  confirm: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Question before an action that cannot be taken back; focus starts on "cancel". */
export function ConfirmDialog({ title, body, confirm, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  const { ref, onKeyDown } = useDialogFocus();
  return (
    <Dialog
      ref={ref}
      role="alertdialog"
      labelledBy="browser-confirm-title"
      aria-modal="true"
      className="max-w-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
        else onKeyDown(event);
      }}
    >
      <h3 id="browser-confirm-title" className="font-semibold">
        {title}
      </h3>
      <p>{body}</p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          data-autofocus
          onClick={onCancel}
          className="ka-btn ka-btn--secondary"
        >
          {t('common.cancel')}
        </button>
        <button type="button" onClick={onConfirm} className="ka-btn ka-btn--danger">
          {confirm}
        </button>
      </div>
    </Dialog>
  );
}
