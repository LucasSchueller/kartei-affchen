import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Id } from '@kartei/core';
import { useLive } from '../store/useLive';
import { BUILTIN_LINK_KINDS } from '@kartei/core';
import type { LinkDraft } from './draft';
import { kindOptions } from './kinds';
import { noteTitle } from './summary';

type TargetType = 'note' | 'deck' | 'tag';
const MAX_RESULTS = 8;

export interface LinksEditorProps {
  /** The note being edited (excluded from the search); undefined while it does not exist yet. */
  noteId: Id | undefined;
  value: readonly LinkDraft[];
  onChange: (next: LinkDraft[]) => void;
}

/** "Verknüpfungen" section of the note editor (ADR 0019 section 3): target, kind, free text. */
export function LinksEditor({ noteId, value, onChange }: LinksEditorProps) {
  const { t } = useTranslation();
  const index = useLive(
    async (s) => {
      const decks = await s.decks.list();
      const notes = await s.notes.listByDecks(decks.map((d) => d.id));
      const deckName = new Map(decks.map((d) => [d.id, d.name]));
      return {
        decks,
        notes: notes.map((n) => ({
          id: n.id,
          title: noteTitle(n) ?? t('note.noSummary'),
          deck: deckName.get(n.deckId) ?? '',
        })),
        custom: (await s.settings.getUser()).linkKinds,
      };
    },
    [t],
  );
  const data = index.status === 'ready' ? index.value : undefined;
  const kinds = useMemo(() => kindOptions(t, data?.custom), [t, data?.custom]);

  const [type, setType] = useState<TargetType>('note');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ id: Id; title: string } | null>(null);
  const [deckId, setDeckId] = useState('');
  const [tag, setTag] = useState('');
  const [kind, setKind] = useState<string>(BUILTIN_LINK_KINDS[0]?.key ?? 'seeAlso');
  const [text, setText] = useState('');

  useEffect(() => {
    setPicked(null);
  }, [type]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !data) return [];
    return data.notes
      .filter((n) => n.id !== noteId && n.title.toLowerCase().includes(q))
      .slice(0, MAX_RESULTS);
  }, [query, data, noteId]);

  const target: { draft: LinkDraft['target']; label: string } | undefined =
    type === 'note' && picked
      ? { draft: { noteId: picked.id }, label: picked.title }
      : type === 'deck' && deckId
        ? {
            draft: { deckId },
            label: data?.decks.find((d) => d.id === deckId)?.name ?? '',
          }
        : type === 'tag' && tag.trim()
          ? { draft: { tag: tag.trim() }, label: tag.trim() }
          : undefined;

  function add() {
    if (!target) return;
    onChange([...value, { target: target.draft, kind, note: text.trim(), label: target.label }]);
    setQuery('');
    setPicked(null);
    setDeckId('');
    setTag('');
    setText('');
  }

  const input = 'ka-input';
  // Enter in these fields must not save the whole note.
  const noSubmit = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') e.preventDefault();
  };
  return (
    <fieldset className="flex flex-col gap-3" data-testid="links-editor">
      <legend className="font-medium">{t('links.title')}</legend>
      {value.length === 0 ? (
        <p className="text-secondary">{t('links.editor.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {value.map((draft, i) => (
            <li key={draft.id ?? `new-${i}`} className="ka-card flex items-center gap-3 p-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm text-muted">
                  {kinds.find((k) => k.key === draft.kind)?.label ?? draft.kind}
                  {!draft.id && ` · ${t('links.editor.pending')}`}
                </span>
                <span className="font-medium">{draft.label}</span>
                {draft.note && <span className="text-sm text-secondary">{draft.note}</span>}
              </span>
              <button
                type="button"
                aria-label={t('links.editor.remove', { target: draft.label })}
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                className="ka-btn ka-btn--glass ka-btn--icon"
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="ka-link cursor-pointer">{t('links.editor.new')}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            {t('links.editor.targetType')}
            <select
              value={type}
              onChange={(e) => setType(e.target.value as TargetType)}
              className={input}
            >
              <option value="note">{t('links.editor.typeNote')}</option>
              <option value="deck">{t('links.editor.typeDeck')}</option>
              <option value="tag">{t('links.editor.typeTag')}</option>
            </select>
          </label>
          {type === 'note' && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                {t('links.editor.search')}
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPicked(null);
                  }}
                  onKeyDown={noSubmit}
                  placeholder={t('links.editor.searchHint')}
                  className={input}
                />
              </label>
              {picked ? (
                <p role="status" className="text-secondary">
                  {t('links.editor.chosen', { title: picked.title })}
                </p>
              ) : query.trim() !== '' && results.length === 0 ? (
                <p role="status" className="text-secondary">
                  {t('links.editor.noResults')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {results.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        aria-label={t('links.editor.pick', { title: r.title })}
                        onClick={() => setPicked({ id: r.id, title: r.title })}
                        className="ka-card flex w-full flex-col p-2 text-left"
                      >
                        <span className="font-medium">{r.title}</span>
                        <span className="text-sm text-muted">{r.deck}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {type === 'deck' && (
            <label className="flex flex-col gap-1">
              {t('links.editor.deck')}
              <select value={deckId} onChange={(e) => setDeckId(e.target.value)} className={input}>
                <option value="">{t('links.editor.deckPlaceholder')}</option>
                {(data?.decks ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {type === 'tag' && (
            <label className="flex flex-col gap-1">
              {t('links.editor.tag')}
              <input
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                onKeyDown={noSubmit}
                className={input}
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            {t('links.editor.kind')}
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
              {kinds.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            {t('links.editor.note')}
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={noSubmit}
              className={input}
            />
          </label>
          <div>
            <button
              type="button"
              disabled={!target}
              onClick={add}
              className="ka-btn ka-btn--secondary"
            >
              {t('links.editor.add')}
            </button>
          </div>
        </div>
      </details>
    </fieldset>
  );
}
