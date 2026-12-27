import { useTranslation } from 'react-i18next';
import { useBlocker } from '@tanstack/react-router';
import { ModalScrim } from '../a11y/ModalScrim';

/** Asks before unsaved input is lost, on every way out of the page. */
export function LeaveQuestion({ hasUnsaved }: { hasUnsaved: () => boolean }) {
  const { t } = useTranslation();
  const blocker = useBlocker({
    shouldBlockFn: hasUnsaved,
    enableBeforeUnload: hasUnsaved,
    withResolver: true,
  });
  if (blocker.status !== 'blocked') return null;
  return (
    <ModalScrim onClose={blocker.reset}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="note-leave-title"
        aria-describedby="note-leave-body"
        className="ka-dialog"
      >
        <h3 id="note-leave-title" className="font-semibold">
          {t('note.leave.title')}
        </h3>
        <p id="note-leave-body">{t('note.leave.body')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={blocker.proceed} className="ka-btn ka-btn--danger">
            {t('note.leave.go')}
          </button>
          <button
            type="button"
            data-autofocus
            onClick={blocker.reset}
            className="ka-btn ka-btn--primary"
          >
            {t('note.leave.stay')}
          </button>
        </div>
      </div>
    </ModalScrim>
  );
}
