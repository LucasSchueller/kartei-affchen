import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { PresetSettings } from '@kartei/core';
import { applyGlossary, ENTRY_ATTR } from './dom';
import { useGlossaryData } from './data';
import { GlossaryPopup } from './GlossaryPopup';

export interface GlossaryLayerProps {
  /** Preset settings of the shown card (`autoLinkGlossary`, `glossaryIds`). */
  settings: Pick<PresetSettings, 'autoLinkGlossary' | 'glossaryIds'>;
  children: ReactNode;
}

function termAt(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>(`.ka-glossary[${ENTRY_ATTR}]`)
    : null;
}

/**
 * Wraps rendered card content: makes `[[g:…]]` references and, per preset, terms found in the
 * text tappable and shows the popup. It works on the rendered HTML of `.markdown` blocks, never
 * on stored text, and re-applies itself when the content changes (reveal, next card).
 */
export function GlossaryLayer({ settings, children }: GlossaryLayerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const data = useGlossaryData(settings.glossaryIds);
  const mode = settings.autoLinkGlossary;
  const [open, setOpen] = useState<{ entryId: string; anchor: HTMLElement } | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !data) return;
    const run = () => {
      observer.disconnect();
      applyGlossary(root, {
        entries: data.entries,
        order: data.order,
        matcher: data.matcher,
        mode,
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true });
    };
    // Rendering the next side or card replaces the HTML: link again before the next paint.
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [data, mode]);

  const show = useCallback((el: HTMLElement) => {
    const entryId = el.getAttribute(ENTRY_ATTR);
    if (entryId) setOpen({ entryId, anchor: el });
  }, []);

  const entry = open ? data?.entries.find((e) => e.id === open.entryId) : undefined;
  return (
    <div
      ref={rootRef}
      onClick={(e) => {
        const el = termAt(e.target);
        if (el) {
          e.preventDefault();
          show(el);
        }
      }}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== 'Enter') return;
        const el = termAt(e.target);
        if (!el || e.target !== el) return;
        e.preventDefault();
        // The study shortcuts must not also reveal or rate.
        e.nativeEvent.stopPropagation();
        show(el);
      }}
    >
      {children}
      {open && entry && (
        <GlossaryPopup
          entry={entry}
          glossary={data?.glossaries.find((g) => g.id === entry.glossaryId)}
          anchor={open.anchor}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
