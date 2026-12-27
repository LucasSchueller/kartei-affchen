import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Deck, Note } from '@kartei/core';
import {
  cardsWithContent,
  DEFAULT_UPDATE,
  KEEP_ALL,
  previewUpdate,
  type NoteInput,
  type UpdateChoices,
  type UpdatePreview,
} from '@kartei/format';
import { cardTypeRegistry } from '../card-types/registry';
import { logger } from '../errors/logger';
import type { ImportAnalysis } from '../import/protocol';
import { useStore } from '../store/StoreProvider';
import { releaseName } from './releaseName';
import { NoteChange, type ComparedNote } from './NoteChange';

type Contents = NonNullable<ImportAnalysis['contents']>;
type Group = keyof UpdateChoices;

/** The choices of each group, the usual one first. */
const CHOICES: { [G in Group]: readonly UpdateChoices[G][] } = {
  created: ['take', 'skip'],
  changed: ['take', 'keep'],
  conflicts: ['mine', 'file'],
  dropped: ['keep', 'remove'],
};
const GROUPS = Object.keys(CHOICES) as Group[];

/** Notes shown at once; a large update is opened in steps. */
const PAGE = 50;

const added = (after: NoteInput): ComparedNote => ({ id: after.id, after });
const gone = (before: Note): ComparedNote => ({ id: before.id, before });

function notesOf(p: UpdatePreview, group: Group): ComparedNote[] {
  if (group === 'created') return p.created.map(added);
  if (group === 'dropped') return p.dropped.map((d) => ({ ...gone(d.note), edited: d.edited }));
  return p[group].map((c) => ({
    id: c.local.id,
    before: c.local,
    after: c.file,
    lost: c.comparison.lost,
    parts: [...c.comparison.conflicts, ...c.comparison.changed],
  }));
}

/**
 * What a newer version of a package changes here, with one decision per group and every note old
 * against new (ADR 0037). Shows nothing if the package is not here yet. `ready` is false while the
 * consequences are not on screen.
 */
export function ImportUpdate({
  contents,
  offer,
  decks,
  initial,
  onChange,
}: {
  /** Already laid onto the local decks (`followPackage`). */
  contents: Contents;
  offer: NonNullable<Contents['offer']>;
  /** Live decks; a change (sync, another tab) compares again. */
  decks: readonly Deck[];
  /** Choices of the aborted run that this one continues. */
  initial: UpdateChoices | null;
  onChange: (choices: UpdateChoices | undefined, ready: boolean) => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const [preview, setPreview] = useState<UpdatePreview | 'failed' | null>(null);
  /** null: the user has not decided, the default holds. */
  const chosen = useRef(initial);
  const [choices, setChoices] = useState<UpdateChoices>(initial ?? DEFAULT_UPDATE);

  useEffect(() => {
    let stale = false;
    onChange(undefined, false);
    previewUpdate(
      {
        decks: contents.decks,
        notes: offer.notes,
        package: offer.package,
        ...(contents.lostNotes ? { lostNotes: contents.lostNotes } : {}),
      },
      decks,
      store.importWriter,
      cardsWithContent(cardTypeRegistry),
    ).then(
      (next) => {
        if (stale) return;
        const choice = chosen.current ?? (next.relation === 'older' ? KEEP_ALL : DEFAULT_UPDATE);
        setPreview(next);
        setChoices(choice);
        onChange(next.known ? choice : undefined, true);
      },
      (e: unknown) => {
        if (stale) return;
        logger.error('update preview failed', { err: e });
        setPreview('failed');
      },
    );
    return () => {
      stale = true;
    };
    // onChange is a new function on every render of the dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contents, offer, decks, store]);

  function choose<G extends Group>(group: G, value: UpdateChoices[G]) {
    const next = { ...choices, [group]: value };
    chosen.current = next;
    setChoices(next);
    onChange(next, true);
  }

  if (preview === null)
    return (
      <p role="status" className="text-sm text-muted">
        {t('import.update.comparing')}
      </p>
    );
  if (preview === 'failed')
    return (
      <p role="alert" className="text-sm text-danger">
        {t('import.update.failed')}
      </p>
    );
  if (!preview.known) return null;

  const here = preview.here && releaseName(t, preview.here);
  const file = releaseName(t, preview.file);
  const groups = GROUPS.map((group) => ({ group, notes: notesOf(preview, group) })).filter(
    (g) => g.notes.length !== 0,
  );
  return (
    <section
      className="flex flex-col gap-3"
      aria-label={t('import.update.title')}
      data-testid="import-update"
    >
      <h3 className="font-medium">{t('import.update.title')}</h3>
      <div className="flex flex-col gap-1 text-sm" data-testid="import-update-release">
        <p>{t('import.update.here', { release: here ?? t('import.update.unknown') })}</p>
        <p>{t('import.update.file', { release: file ?? t('import.update.unknown') })}</p>
      </div>
      {preview.relation === 'older' && (
        <p role="alert" className="ka-notice text-sm" data-testid="import-update-older">
          {t('import.update.older')}
        </p>
      )}
      <p className="text-sm">
        {groups.length === 0
          ? t('import.update.nothing')
          : t('import.update.unchanged', { count: preview.unchanged })}
      </p>
      {groups.map(({ group, notes }) => (
        <fieldset
          key={group}
          className="flex flex-col gap-2 border-t border-line pt-3"
          data-testid={`import-update-${group}`}
        >
          <legend className="sr-only">
            {t(`import.update.${group}.title`, { count: notes.length })}
          </legend>
          <p className="font-medium" aria-hidden="true">
            {t(`import.update.${group}.title`, { count: notes.length })}
          </p>
          <GroupHint group={group} preview={preview} />
          {CHOICES[group].map((value) => (
            <label key={value} className="flex items-start gap-2">
              <input
                type="radio"
                className="mt-1.5 shrink-0"
                name={`import-update-${group}`}
                data-testid={`import-update-${group}-${value}`}
                checked={choices[group] === value}
                onChange={() => choose(group, value)}
              />
              <span>{t(`import.update.${group}.${value}`)}</span>
            </label>
          ))}
          <Notes group={group} notes={notes} />
        </fieldset>
      ))}
    </section>
  );
}

const sum = (counts: readonly number[]): number => counts.reduce((a, b) => a + b, 0);

/** What to know before deciding: why it is a conflict, and which learning state or text would go. */
function GroupHint({ group, preview }: { group: Group; preview: UpdatePreview }) {
  const { t } = useTranslation();
  const hints: string[] = [];
  if (group === 'conflicts')
    hints.push(
      preview.conflicts.some((c) => c.comparison.unsure)
        ? t('import.update.conflicts.unsure')
        : t('import.update.conflicts.hint'),
    );
  if (group === 'changed' || group === 'conflicts') {
    const lost = sum(preview[group].map((c) => c.comparison.lost));
    if (lost !== 0) hints.push(t('import.update.lost', { count: lost }));
  }
  if (group === 'dropped') {
    const learned = sum(preview.dropped.map((d) => d.learned));
    const edited = (how: 'yes' | 'maybe') => preview.dropped.filter((d) => d.edited === how).length;
    if (learned !== 0) hints.push(t('import.update.dropped.learned', { count: learned }));
    if (edited('yes') !== 0)
      hints.push(t('import.update.dropped.edited', { count: edited('yes') }));
    if (edited('maybe') !== 0)
      hints.push(t('import.update.dropped.maybeEdited', { count: edited('maybe') }));
  }
  return hints.map((text) => (
    <p key={text} className="text-sm text-muted">
      {text}
    </p>
  ));
}

function Notes({ group, notes }: { group: Group; notes: readonly ComparedNote[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ka-link cursor-pointer" data-testid={`import-update-${group}-list`}>
        {t('import.update.look', { count: notes.length })}
      </summary>
      {open && (
        <ul className="mt-2 flex flex-col gap-2">
          {notes.slice(0, shown).map((n) => (
            <li key={n.id}>
              <NoteChange note={n} />
            </li>
          ))}
          {shown < notes.length && (
            <li>
              <button
                type="button"
                className="ka-link ka-btn-text"
                onClick={() => setShown((n) => n + PAGE)}
              >
                {t('import.update.more', { count: Math.min(PAGE, notes.length - shown) })}
              </button>
            </li>
          )}
        </ul>
      )}
    </details>
  );
}
