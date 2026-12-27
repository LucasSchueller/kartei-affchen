import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { SourceRef } from '@kartei/core';
import { useLive } from '../store/useLive';

export interface SourceRefsEditorProps {
  value: readonly SourceRef[];
  onChange: (next: SourceRef[]) => void;
}

/** "Belege" section of the note editor: pick a source, page and section, add or remove. */
export function SourceRefsEditor({ value, onChange }: SourceRefsEditorProps) {
  const { t } = useTranslation();
  const sources = useLive((s) => s.sources.list(), []);
  const list = sources.status === 'ready' ? sources.value : [];
  const [sourceId, setSourceId] = useState('');
  const [page, setPage] = useState('');
  const [section, setSection] = useState('');
  const chosen = sourceId || list[0]?.id || '';

  function add() {
    if (!chosen) return;
    const p = page.trim();
    const s = section.trim();
    onChange([
      ...value,
      { sourceId: chosen, ...(p ? { page: p } : {}), ...(s ? { section: s } : {}) },
    ]);
    setPage('');
    setSection('');
  }

  // Closing without the button must not lose a page or section that was already typed.
  const pending = useRef<(() => void) | undefined>(undefined);
  pending.current = page.trim() || section.trim() ? add : undefined;
  useEffect(() => () => pending.current?.(), []);

  return (
    <section
      data-slot="sources"
      aria-label={t('note.sources.title')}
      className="flex flex-col gap-3"
    >
      {value.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label={t('note.sources.listLabel')}>
          {value.map((ref, index) => {
            const known = list.find((s) => s.id === ref.sourceId);
            const parts = [
              known ? known.short : t('study.evidence.removed'),
              ref.page ? t('note.sources.pageShort', { page: ref.page }) : '',
              ref.section ?? '',
            ].filter((x) => x !== '');
            const label = parts.join(' · ');
            return (
              <li key={`${ref.sourceId}-${index}`} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">{label}</span>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                  aria-label={t('note.sources.remove', { label })}
                  className="ka-btn ka-btn--secondary ka-btn--compact"
                >
                  <Icon name="trash" size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {sources.status === 'ready' && list.length === 0 ? (
        <p className="text-secondary">
          {t('note.sources.none')}{' '}
          <Link to="/quellen" className="ka-link">
            {t('note.sources.manage')}
          </Link>
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            {t('note.sources.source')}
            <select
              value={chosen}
              onChange={(e) => setSourceId(e.target.value)}
              className="ka-input"
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.short}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t('note.sources.page')}
            <input value={page} onChange={(e) => setPage(e.target.value)} className="ka-input" />
          </label>
          <label className="flex flex-col gap-1">
            {t('note.sources.section')}
            <input
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="ka-input"
            />
          </label>
          <div className="sm:col-span-3">
            <button type="button" onClick={add} className="ka-btn ka-btn--secondary gap-2">
              <Icon name="plus" size={18} />
              {t('note.sources.add')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
