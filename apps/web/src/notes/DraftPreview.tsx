import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { StudyEntry } from '@kartei/session';
import { ModalScrim } from '../a11y/ModalScrim';
import { CardViewer } from '../study/CardViewer';

/** The cards of the open editor as they will look while studying, before anything is saved. */
export function DraftPreview({
  entries,
  onClose,
}: {
  entries: readonly StudyEntry[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  return (
    <ModalScrim onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="draft-preview-title"
        className="ka-dialog ka-dialog--card"
        data-testid="draft-preview"
      >
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <h3 id="draft-preview-title" className="font-semibold">
              {t('note.preview.title')}
            </h3>
            {entries.length > 1 && (
              <p className="text-sm text-muted">
                {t('study.progress', { position: index + 1, total: entries.length })}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('note.preview.close')}
            className="ka-btn ka-btn--secondary ka-btn--icon"
          >
            <Icon name="close" />
          </button>
        </div>
        <CardViewer
          entries={entries}
          index={index}
          onIndex={setIndex}
          showLinks={false}
          end={
            <button type="button" onClick={onClose} className="ka-btn ka-btn--primary ka-btn--l">
              {t('note.preview.close')}
            </button>
          }
        />
      </div>
    </ModalScrim>
  );
}
