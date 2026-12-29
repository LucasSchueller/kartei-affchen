import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Dialog, Icon } from '@kartei/ui';
import type { Glossary, GlossaryEntry } from '@kartei/core';
import { MarkdownPreview } from '../card-types/MarkdownPreview';
import { useMediaUrls } from '../media/urls';
import { useLive } from '../store/useLive';
import type { Evidence } from '../sources/evidence';
import { EvidenceLine } from '../sources/EvidenceLine';
import { entryEvidence } from './entryEvidence';

export interface GlossaryPopupProps {
  entry: GlossaryEntry;
  glossary: Glossary | undefined;
  /** The tapped term: the popover sits below it and focus returns to it. */
  anchor: HTMLElement;
  onClose: () => void;
}

/** Keys belong to the popup while it is open: the study shortcuts (rating, reveal) must not fire. */
function contain(e: KeyboardEvent): void {
  e.nativeEvent.stopPropagation();
}

function useEntryEvidence(entry: GlossaryEntry, glossary: Glossary | undefined): Evidence[] {
  const { t } = useTranslation();
  const sources = useLive((s) => s.sources.list(), []);
  const list = sources.status === 'ready' ? sources.value : [];
  return entryEvidence(t, entry, glossary, list);
}

/** The full entry as an overlay (the session behind it keeps its state). */
function EntryOverlay({
  entry,
  glossary,
  onClose,
}: {
  entry: GlossaryEntry;
  glossary: Glossary | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const evidence = useEntryEvidence(entry, glossary);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { resolve } = useMediaUrls(entry.image ? [entry.image] : []);
  const image = entry.image ? resolve(entry.image) : undefined;
  useEffect(() => closeRef.current?.focus(), []);
  return createPortal(
    <div
      className="ka-scrim"
      onKeyDown={(e) => {
        contain(e);
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <Dialog labelledBy={titleId} className="max-h-full max-w-lg overflow-y-auto">
        <h3 id={titleId} className="text-xl font-semibold">
          {entry.term}
        </h3>
        {entry.latin && <p className="text-secondary italic">{entry.latin}</p>}
        {entry.synonyms.length > 0 && (
          <p className="text-sm text-muted">
            {t('glossary.popup.synonyms', { list: entry.synonyms.join(', ') })}
          </p>
        )}
        {entry.short && <p>{entry.short}</p>}
        {entry.long && <MarkdownPreview source={entry.long} className="markdown" />}
        {image && <img src={image} alt={entry.term} className="max-w-full rounded-ka-m" />}
        {evidence.length > 0 && <EvidenceLine items={evidence} className="text-sm text-muted" />}
        <div className="flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="ka-btn ka-btn--secondary"
          >
            {t('glossary.popup.close')}
          </button>
        </div>
      </Dialog>
    </div>,
    document.body,
  );
}

/**
 * Popover for a glossary term: term, Latin form, short explanation and source. "Mehr" opens the
 * whole entry as an overlay. Enter on the focused term opens it, Escape closes it and focus
 * returns to the term (ADR 0019 section 2).
 */
export function GlossaryPopup({ entry, glossary, anchor, onClose }: GlossaryPopupProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const evidence = useEntryEvidence(entry, glossary);

  // Focus goes to the popover, back to the term on close (also when the term left the DOM).
  const close = () => {
    onClose();
    if (anchor.isConnected) anchor.focus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    setPos({
      top: rect.bottom + 8,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    });
  }, [anchor]);
  useEffect(() => ref.current?.focus(), []);

  useEffect(() => {
    function outside(e: PointerEvent) {
      const target = e.target as Node;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      if ((target as Element).closest?.('[role="dialog"]')) return;
      closeRef.current();
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [anchor]);

  if (more) {
    return (
      <EntryOverlay
        entry={entry}
        glossary={glossary}
        onClose={() => {
          setMore(false);
          closeRef.current();
        }}
      />
    );
  }
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(e) => {
        contain(e);
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      className="ka-dialog fixed z-20 gap-2 p-4"
      style={{ top: pos.top, left: pos.left, width: 'min(320px, calc(100vw - 16px))' }}
    >
      <p id={titleId} className="font-semibold">
        {entry.term}
      </p>
      {entry.latin && <p className="text-sm text-secondary italic">{entry.latin}</p>}
      {entry.short ? (
        <p>{entry.short}</p>
      ) : (
        <p className="text-sm text-muted">{t('glossary.popup.noShort')}</p>
      )}
      {evidence.length > 0 && <EvidenceLine items={evidence} className="text-sm text-muted" />}
      <div className="flex justify-between gap-2">
        <button
          type="button"
          onClick={() => setMore(true)}
          className="ka-btn ka-btn--primary gap-2"
        >
          {t('glossary.popup.more')}
          <Icon name="chevron" size={16} />
        </button>
        <button type="button" onClick={close} className="ka-btn ka-btn--secondary">
          {t('glossary.popup.close')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
