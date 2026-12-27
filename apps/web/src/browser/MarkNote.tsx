import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Id } from '@kartei/core';
import { useStore } from '../store/StoreProvider';
import { setMarkNote } from './actions';

/** Longest note; enough for a question, short enough for a list. */
const MAX_LENGTH = 2000;

/**
 * Optional note on the mark of a card. Saves when the field loses the focus or disappears, so
 * going on to the next card never drops a text.
 */
export function MarkNote({
  cardId,
  note,
  showText = false,
}: {
  cardId: Id;
  note: string | undefined;
  /** Shows the text itself; off while studying, because it can give away the answer. */
  showText?: boolean;
}) {
  const { t } = useTranslation();
  const store = useStore();
  /** null = closed */
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const unsaved = useRef<string | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    const text = unsaved.current;
    if (text === null) return true;
    const result = await setMarkNote(store, cardId, text);
    if (result.error !== undefined) return false;
    // Typed on while saving: that text is still open.
    if (unsaved.current === text) unsaved.current = null;
    return true;
  }, [store, cardId]);

  useEffect(() => {
    // A phone may end the app in the background without any other event.
    const onHide = () => {
      if (document.visibilityState === 'hidden') void save();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void save();
    };
  }, [save]);

  async function saveShown(close: boolean) {
    const ok = await save();
    setFailed(!ok);
    if (ok && close) setDraft(null);
  }

  if (draft !== null) {
    return (
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {t('mark.note.label')}
          <textarea
            autoFocus
            rows={3}
            maxLength={MAX_LENGTH}
            value={draft}
            onChange={(e) => {
              unsaved.current = e.target.value;
              setDraft(e.target.value);
            }}
            onBlur={() => void saveShown(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') void saveShown(true);
            }}
            className="ka-input"
          />
        </label>
        {failed && (
          <p role="alert" className="text-sm text-danger">
            {t('mark.note.failed')}
          </p>
        )}
        <button
          type="button"
          className="ka-btn ka-btn--secondary ka-btn--compact self-start"
          onClick={() => void saveShown(true)}
        >
          {t('mark.note.done')}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      {showText && note && (
        <p className="text-sm break-words whitespace-pre-wrap" data-testid="mark-note">
          {note}
        </p>
      )}
      <button
        type="button"
        className="ka-link ka-btn-text inline-flex items-center gap-2 text-sm"
        onClick={() => setDraft(note ?? '')}
      >
        <Icon name="edit" size={16} />
        {t(note ? (showText ? 'mark.note.edit' : 'mark.note.show') : 'mark.note.add')}
      </button>
    </div>
  );
}
