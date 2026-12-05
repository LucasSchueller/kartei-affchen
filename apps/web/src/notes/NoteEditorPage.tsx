import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { generateCardsChecked, parseFields } from '@kartei/card-types';
import type { Note, Tier } from '@kartei/core';
import { cardTypeRegistry, viewFor } from '../card-types/registry';
import { useStore } from '../store/StoreProvider';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';

function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
}

interface FormProps {
  deckId: string;
  /** Existing note (edit) or undefined (create). */
  note: Note | undefined;
  /** Card type of the note; for new notes the chosen one. */
  typeId: string;
}

function NoteForm({ deckId, note, typeId }: FormProps) {
  const { t } = useTranslation();
  const store = useStore();
  const navigate = useNavigate();
  const def = cardTypeRegistry.get(typeId);
  const view = viewFor(typeId);
  // Stored fields that do not parse are never replaced by empty ones: saving is blocked instead.
  const [initial] = useState<{ fields: unknown; failed: boolean }>(() => {
    if (!def) return { fields: undefined, failed: false };
    if (!note) return { fields: def.emptyFields(), failed: false };
    try {
      return { fields: parseFields(def, note.fields, note.typeVersion), failed: false };
    } catch (err) {
      logActionError('notes', err);
      return { fields: undefined, failed: true };
    }
  });
  const [fields, setFields] = useState<unknown>(initial.fields);
  const [tags, setTags] = useState(note?.tags.join(', ') ?? '');
  const [tier, setTier] = useState<Tier>(note?.tier ?? 'kern');
  const [extra, setExtra] = useState(note?.extra ?? '');
  const [annotation, setAnnotation] = useState(note?.annotation ?? '');
  const [error, setError] = useState(false);
  const [invalid, setInvalid] = useState(false);

  if (!def || !view) {
    return <p role="status">{t('note.unknownType', { type: typeId })}</p>;
  }
  if (initial.failed) {
    return (
      <p role="alert" className="rounded bg-red-100 p-2 text-red-800">
        {t('note.loadFailed')}
      </p>
    );
  }
  const { Editor } = view;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!def) return;
    setError(false);
    const first = (fields as { front?: unknown } | undefined)?.front;
    if (typeof first === 'string' && first.trim() === '') {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    try {
      const parsed = parseFields(def, fields, def.version);
      const specs = generateCardsChecked(def, parsed);
      if (note) {
        await store.notes.update(
          note.id,
          {
            fields: { ...note.fields, ...(parsed as Record<string, unknown>) },
            typeVersion: def.version,
            tags: parseTags(tags),
            tier,
            extra,
            annotation,
          },
          specs,
        );
      } else {
        await store.notes.create(
          {
            deckId,
            type: def.id,
            typeVersion: def.version,
            fields: parsed as Record<string, unknown>,
            tags: parseTags(tags),
            tier,
            sources: [],
            ...(extra ? { extra } : {}),
            ...(annotation ? { annotation } : {}),
          },
          specs,
        );
      }
      await navigate({ to: '/decks/$deckId', params: { deckId } });
    } catch (err) {
      logActionError('notes', err);
      setError(true);
    }
  }

  const input = 'rounded border border-stone-400 p-2';
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
      <p className="text-stone-700">{t(def.labelKey)}</p>
      <Editor fields={fields} onChange={setFields} />
      {invalid && (
        <p role="alert" className="text-red-800">
          {t('note.frontRequired')}
        </p>
      )}
      <label className="flex flex-col gap-1">
        {t('note.tags')}
        <input
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder={t('note.tagsHint')}
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t('note.tier')}
        <select value={tier} onChange={(e) => setTier(e.target.value as Tier)} className={input}>
          <option value="kern">{t('note.tierKern')}</option>
          <option value="vertiefung">{t('note.tierVertiefung')}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        {t('note.extra')}
        <textarea
          rows={2}
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1">
        {t('note.annotation')}
        <textarea
          rows={2}
          value={annotation}
          onChange={(e) => setAnnotation(e.target.value)}
          className={input}
        />
      </label>
      {error && (
        <p role="alert" className="rounded bg-red-100 p-2 text-red-800">
          {t('note.saveError')}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="rounded bg-amber-700 px-3 py-1 text-white">
          {t('common.save')}
        </button>
        <Link
          to="/decks/$deckId"
          params={{ deckId }}
          className="rounded border border-stone-400 px-3 py-1"
        >
          {t('common.cancel')}
        </Link>
      </div>
    </form>
  );
}

export function NewNotePage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/decks/$deckId/notes/new' });
  const live = useLive((s) => s.decks.get(deckId), [deckId]);
  const types = cardTypeRegistry.list();
  const [typeId, setTypeId] = useState(() => types[0]?.id ?? '');
  return (
    <section className="flex flex-col gap-3">
      <Link to="/decks/$deckId" params={{ deckId }} className="text-amber-800 underline">
        {t('note.backToDeck')}
      </Link>
      <h2 className="text-2xl font-semibold">{t('note.newTitle')}</h2>
      {live.status === 'ready' && !live.value && <p>{t('deck.notFound')}</p>}
      <label className="flex flex-col gap-1">
        {t('note.type')}
        <select
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          className="rounded border border-stone-400 p-2"
        >
          {types.map((def) => (
            <option key={def.id} value={def.id}>
              {t(def.labelKey)}
            </option>
          ))}
        </select>
      </label>
      {live.status === 'ready' && live.value && (
        <NoteForm key={typeId} deckId={deckId} note={undefined} typeId={typeId} />
      )}
    </section>
  );
}

export function EditNotePage() {
  const { t } = useTranslation();
  const { noteId } = useParams({ from: '/notes/$noteId' });
  // Loaded once: later live updates must not overwrite what the user is typing.
  const live = useLive((s) => s.notes.get(noteId), [noteId]);
  const note = live.status === 'ready' ? live.value : undefined;
  return (
    <section className="flex flex-col gap-3">
      {note ? (
        <Link
          to="/decks/$deckId"
          params={{ deckId: note.deckId }}
          className="text-amber-800 underline"
        >
          {t('note.backToDeck')}
        </Link>
      ) : (
        <Link to="/decks" className="text-amber-800 underline">
          {t('common.back')}
        </Link>
      )}
      <h2 className="text-2xl font-semibold">{t('note.editTitle')}</h2>
      {live.status === 'ready' && !note && <p>{t('note.notFound')}</p>}
      {note && <NoteForm key={note.id} deckId={note.deckId} note={note} typeId={note.type} />}
    </section>
  );
}
