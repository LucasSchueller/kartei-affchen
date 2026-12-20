import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import type { Id } from '@kartei/core';
import { NotePreview } from './NotePreview';

const PreviewContext = createContext<(noteId: Id) => void>(() => undefined);

/** Opens the preview overlay of a note (inside a `NoteRefPreview`). */
export function useOpenNotePreview(): (noteId: Id) => void {
  return useContext(PreviewContext);
}

/**
 * Wraps the card area: tapping a rendered `[[n:<id>|Text]]` reference opens the preview of that
 * note, and so do the entries of the link box (ADR 0019 section 3).
 */
export function NoteRefPreview({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState<Id | null>(null);
  const show = useCallback((id: Id) => setOpen(id), []);
  return (
    <PreviewContext.Provider value={show}>
      <div
        {...(className ? { className } : {})}
        onClick={(e) => {
          const target = e.target instanceof Element ? e.target.closest('a[data-note-ref]') : null;
          const id = target?.getAttribute('data-note-ref');
          if (!id) return;
          e.preventDefault();
          setOpen(id);
        }}
      >
        {children}
      </div>
      {open && <NotePreview noteId={open} onClose={() => setOpen(null)} />}
    </PreviewContext.Provider>
  );
}
