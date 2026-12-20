import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cardRefFor, collectMediaIds, parseFields } from '@kartei/card-types';
import { renderMarkdown } from '@kartei/content';
import { Dialog, Icon } from '@kartei/ui';
import type { Id, KarteiStore } from '@kartei/core';
import { useDialogFocus } from '../a11y/useDialogFocus';
import { cardTypeRegistry } from '../card-types/registry';
import { logActionError } from '../errors/logAction';
import { useMediaUrls } from '../media/urls';
import { useLive } from '../store/useLive';

function Html({ html }: { html: string }) {
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

type Loaded =
  | { kind: 'missing' }
  | { kind: 'noCards' }
  | { kind: 'unsupported' }
  | {
      kind: 'ok';
      front: string;
      back: string;
      mediaIds: string[];
    };

/** Front and back of the first card of a note, read-only. Never throws. */
async function loadPreview(store: KarteiStore, noteId: Id): Promise<Loaded> {
  const note = await store.notes.get(noteId);
  if (!note) return { kind: 'missing' };
  const cards = await store.cards.listByNotes([noteId]);
  const first = [...cards].sort((a, b) => a.ordinal - b.ordinal)[0];
  if (!first) return { kind: 'noCards' };
  const def = cardTypeRegistry.get(note.type);
  if (!def) return { kind: 'unsupported' };
  try {
    const fields = parseFields(def, note.fields, note.typeVersion);
    const ref = cardRefFor(def, fields, first.ordinal);
    if (!ref) return { kind: 'unsupported' };
    const faces = def.faces(fields, ref);
    return {
      kind: 'ok',
      front: faces.front,
      back: faces.back,
      mediaIds: collectMediaIds(def, fields),
    };
  } catch (err) {
    logActionError('study', err);
    return { kind: 'unsupported' };
  }
}

/**
 * Preview overlay of a linked note: front and back of its first card. The session behind keeps
 * running; keys are not passed on while the overlay is open (ADR 0019 section 3).
 */
export function NotePreview({ noteId, onClose }: { noteId: Id; onClose: () => void }) {
  const { t } = useTranslation();
  const live = useLive((s) => loadPreview(s, noteId), [noteId]);
  const loaded = live.status === 'ready' ? live.value : undefined;
  const mediaIds = useMemo(() => (loaded?.kind === 'ok' ? loaded.mediaIds : []), [loaded]);
  const { resolve } = useMediaUrls(mediaIds);
  const focus = useDialogFocus();

  const html = useMemo(
    () =>
      loaded?.kind === 'ok'
        ? {
            front: renderMarkdown(loaded.front, { resolveMedia: resolve }),
            back:
              loaded.back.trim() === ''
                ? ''
                : renderMarkdown(loaded.back, { resolveMedia: resolve }),
          }
        : undefined,
    [loaded, resolve],
  );

  return (
    <div
      className="ka-scrim"
      onClick={onClose}
      onKeyDown={(e) => {
        // The session's shortcuts listen on the window: keep them out while this is open.
        e.stopPropagation();
        focus.onKeyDown(e);
        if (e.key === 'Escape') onClose();
      }}
    >
      <Dialog
        ref={focus.ref}
        labelledBy="note-preview-title"
        aria-modal="true"
        data-testid="note-preview"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="note-preview-title" className="text-lg font-semibold">
          {t('links.preview.title')}
        </h3>
        {live.status === 'ready' && loaded?.kind === 'missing' && (
          <p role="status">{t('links.preview.missing')}</p>
        )}
        {loaded?.kind === 'noCards' && <p role="status">{t('links.preview.noCards')}</p>}
        {loaded?.kind === 'unsupported' && <p role="status">{t('links.preview.unsupported')}</p>}
        {html && (
          <div className="flex flex-col gap-3">
            <section aria-label={t('links.preview.front')} data-testid="note-preview-front">
              <Html html={html.front} />
            </section>
            {html.back !== '' && (
              <section
                aria-label={t('links.preview.back')}
                className="border-t border-line pt-3 text-secondary"
                data-testid="note-preview-back"
              >
                <Html html={html.back} />
              </section>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-autofocus
            onClick={onClose} className="ka-btn ka-btn--primary">
            <Icon name="close" size={16} />
            {t('links.preview.close')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
