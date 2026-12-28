import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalScrim } from './ModalScrim';

/** Asks before unsaved input is lost; staying is the safe answer and has the focus. */
export function DiscardQuestion({
  onStay,
  onDiscard,
}: {
  onStay: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <ModalScrim onClose={onStay}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={id}
        aria-describedby={`${id}-body`}
        className="ka-dialog"
      >
        <h3 id={id} className="font-semibold">
          {t('note.leave.title')}
        </h3>
        <p id={`${id}-body`}>{t('note.leave.body')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onDiscard} className="ka-btn ka-btn--danger">
            {t('note.leave.go')}
          </button>
          <button type="button" data-autofocus onClick={onStay} className="ka-btn ka-btn--primary">
            {t('note.leave.stay')}
          </button>
        </div>
      </div>
    </ModalScrim>
  );
}
