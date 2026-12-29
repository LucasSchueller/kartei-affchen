import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { generateCardsChecked, parseFields } from '@kartei/card-types';
import type { Id, Note } from '@kartei/core';
import type { NoteInput, NotePart } from '@kartei/format';
import { tagText } from '../notes/tags';
import { cardTypeRegistry } from '../card-types/registry';
import { MarkdownPreview } from '../card-types/MarkdownPreview';
import { markChanges } from './markChanges';

/** A note as it is here, as it is in the file, or both. */
export interface ComparedNote {
  id: Id;
  before?: Note;
  after?: NoteInput;
  /** Where both differ. */
  parts?: readonly NotePart[];
  /** Cards with a learning state that would go with the version of the file. */
  lost?: number;
  /** Not in the file any more: whether the user worked on it. */
  edited?: 'yes' | 'maybe' | 'no';
}

type Content = Pick<Note, 'type' | 'typeVersion' | 'fields'>;

/** Cards of one note that are shown; the rest is only counted. */
const MAX_CARDS = 3;

const REVEALED = { active: 'all', reveal: true } as const;

/** Front and back of every card by its key; null if the note cannot be read. */
function cardTexts(n: Content | undefined): Map<string, string> | null {
  if (!n) return new Map();
  const def = cardTypeRegistry.get(n.type);
  if (!def) return null;
  try {
    const fields = parseFields(def, n.fields, n.typeVersion);
    const texts = generateCardsChecked(def, fields).map((card): [string, string] => {
      const { front, back } = def.faces(fields, card);
      // with the clozes open both sides are often the same, or the back repeats the front
      const sides = back.startsWith(front) ? [back] : [front, back];
      return [card.key, sides.filter((s) => s.trim() !== '').join('\n\n---\n\n')];
    });
    // the cards of a cloze text all show the same
    const seen = new Set<string>();
    return new Map(texts.filter(([, text]) => !seen.has(text) && seen.add(text)));
  } catch {
    return null;
  }
}

function summaryOf(n: Content): string | undefined {
  const def = cardTypeRegistry.get(n.type);
  try {
    return def?.summary(parseFields(def, n.fields, n.typeVersion)).trim() || undefined;
  } catch {
    return undefined;
  }
}

const Mark = ({ children }: { children: string }) => (
  <span className="block text-muted" data-testid="note-change-mark">
    {children}
  </span>
);

/** One note that opens to show it old against new. */
export function NoteChange({ note }: { note: ComparedNote }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const any = note.after ?? note.before;
  return (
    <details
      className="rounded-xl border border-line px-3 py-2"
      data-testid="note-change"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm break-words">
        {(any && summaryOf(any)) ?? t('import.update.untitled')}
        {note.edited === 'yes' && <Mark>{t('import.update.edited')}</Mark>}
        {note.edited === 'maybe' && <Mark>{t('import.update.maybeEdited')}</Mark>}
        {!!note.lost && <Mark>{t('import.update.lostHere', { count: note.lost })}</Mark>}
      </summary>
      {open && <Comparison note={note} />}
    </details>
  );
}

function Comparison({ note: { before, after, parts } }: { note: ComparedNote }) {
  const { t } = useTranslation();
  const both = before !== undefined && after !== undefined;
  const others = (parts ?? []).filter((p) => p !== 'content');
  return (
    <div className="mt-3 flex flex-col gap-4">
      {(!both || parts?.includes('content')) && <Cards before={before} after={after} />}
      {both &&
        others.map((part) => (
          <div key={part} className="flex flex-col gap-1">
            <p className="text-sm font-medium">{t(`import.update.part.${part}`)}</p>
            {part === 'sources' ? (
              <p className="text-sm">{t('import.update.sourcesChanged')}</p>
            ) : (
              <Sides
                before={partText(part, before) || t('import.update.empty')}
                after={partText(part, after) || t('import.update.empty')}
              />
            )}
          </div>
        ))}
    </div>
  );

  function partText(part: NotePart, n: Note | NoteInput): string {
    if (part === 'tags') return n.tags.map(tagText).join(', ');
    if (part === 'tier') return t(n.tier === 'kern' ? 'note.tierKern' : 'note.tierVertiefung');
    return (part === 'extra' ? n.extra : n.license) ?? '';
  }
}

function Cards({ before, after }: { before: Note | undefined; after: NoteInput | undefined }) {
  const { t } = useTranslation();
  const [old, next] = [cardTexts(before), cardTexts(after)];
  if (!old || !next) return <p className="text-sm">{t('import.update.unreadable')}</p>;
  const keys = [...new Set([...old.keys(), ...next.keys()])].filter(
    (k) => old.get(k) !== next.get(k),
  );
  // masks and modes are no text
  if (keys.length === 0) {
    return <p className="text-sm">{t('import.update.sameText')}</p>;
  }
  return (
    <>
      {keys.slice(0, MAX_CARDS).map((k) => (
        <Sides key={k} before={old.get(k)} after={next.get(k)} />
      ))}
      {MAX_CARDS < keys.length && (
        <p className="text-sm text-muted">
          {t('import.update.moreCards', { count: keys.length - MAX_CARDS })}
        </p>
      )}
    </>
  );
}

function Sides({ before, after }: { before: string | undefined; after: string | undefined }) {
  const { t } = useTranslation();
  const [old, next] =
    before !== undefined && after !== undefined ? markChanges(before, after) : [before, after];
  return (
    <div
      className={`grid gap-3 ${old !== undefined && next !== undefined ? 'sm:grid-cols-2' : ''}`}
    >
      {old !== undefined && (
        <section className="flex min-w-0 flex-col gap-1" data-testid="note-change-before">
          <h4 className="text-xs font-medium text-muted">{t('import.update.before')}</h4>
          <MarkdownPreview source={old} cloze={REVEALED} />
        </section>
      )}
      {next !== undefined && (
        <section className="flex min-w-0 flex-col gap-1" data-testid="note-change-after">
          <h4 className="text-xs font-medium text-muted">{t('import.update.after')}</h4>
          <MarkdownPreview
            source={next}
            cloze={REVEALED}
            missingLabel={t('import.update.newImage')}
          />
        </section>
      )}
    </div>
  );
}
