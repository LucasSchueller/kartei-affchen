import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Deck } from '@kartei/core';
import { previewDeleted, type DeletedPreview } from '@kartei/format';
import { logger } from '../errors/logger';
import type { ImportAnalysis, RestoreChoice } from '../import/protocol';
import { useStore } from '../store/StoreProvider';

type Contents = NonNullable<ImportAnalysis['contents']>;

const MAX_NAMES = 8;
const CHOICES = ['keep', 'discard', 'leave'] as const;

/**
 * What the file has but was deleted here, and whether it comes back (ADR 0032). Shows nothing if
 * nothing was deleted. `ready` is false while the consequences are not on screen yet.
 */
export function ImportDeleted({
  contents,
  decks,
  initial,
  onChange,
}: {
  contents: Contents;
  /** Live decks; a change (sync, another tab) counts again. */
  decks: readonly Deck[];
  /** Choice of the aborted run that this one continues. */
  initial: RestoreChoice | 'leave' | null;
  onChange: (choice: RestoreChoice | undefined, ready: boolean) => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const [preview, setPreview] = useState<DeletedPreview | 'failed' | null>(null);
  /** null: the user has not decided, the default holds. */
  const [chosen, setChosen] = useState(initial);

  // Whole decks are expected back. Single deleted notes were sorted out, they stay away.
  const choiceFor = (p: DeletedPreview) =>
    chosen === 'discard' && p.learned === 0
      ? 'keep' // nothing to discard, the option is not offered
      : (chosen ?? (p.decks.length > 0 ? 'keep' : 'leave'));
  const report = (p: DeletedPreview, choice: RestoreChoice | 'leave') =>
    onChange(p.notes === 0 || choice === 'leave' ? undefined : choice, true);

  useEffect(() => {
    let stale = false;
    onChange(undefined, false);
    previewDeleted(contents, store.importWriter).then(
      (next) => {
        if (stale) return;
        setPreview(next);
        report(next, choiceFor(next));
      },
      (e: unknown) => {
        if (stale) return;
        logger.error('deleted preview failed', { err: e });
        setPreview('failed');
        onChange(undefined, true);
      },
    );
    return () => {
      stale = true;
    };
    // the callbacks are new functions on every render of the dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contents, decks, store]);

  if (preview === null)
    return (
      <p role="status" className="text-sm text-muted">
        {t('import.deleted.counting')}
      </p>
    );
  if (preview === 'failed')
    return (
      <p role="alert" className="text-sm text-danger">
        {t('import.deleted.failed')}
      </p>
    );

  const names = (list: readonly string[]): string => {
    const shown = list.slice(0, MAX_NAMES).map((name) => t('import.deleted.name', { name }));
    const more = list.length - shown.length;
    return [...shown, ...(more > 0 ? [t('import.deleted.more', { count: more })] : [])].join(', ');
  };
  const parents = preview.parents.length > 0 && (
    <span className="text-sm text-muted">
      {t('import.deleted.parents', {
        count: preview.parents.length,
        list: names(preview.parents),
      })}
    </span>
  );
  if (preview.notes === 0) return parents ? <p>{parents}</p> : null;

  const choice = choiceFor(preview);
  const choices = CHOICES.filter((key) => key !== 'discard' || preview.learned !== 0);
  return (
    <fieldset className="flex flex-col gap-3" data-testid="import-deleted">
      <legend className="mb-1 font-medium">{t('import.deleted.title')}</legend>
      <p className="text-sm">{t('import.deleted.notes', { count: preview.notes })}</p>
      {preview.decks.length > 0 && (
        <p className="text-sm">
          {t('import.deleted.decks', { count: preview.decks.length, list: names(preview.decks) })}
        </p>
      )}
      {choices.map((key) => (
        <label key={key} className="flex items-start gap-2">
          <input
            type="radio"
            className="mt-1.5 shrink-0"
            name="import-deleted"
            data-testid={`import-deleted-${key}`}
            checked={choice === key}
            onChange={() => {
              setChosen(key);
              report(preview, key);
            }}
          />
          <span className="flex flex-col">
            <span>
              {t(
                key === 'keep' && preview.learned === 0
                  ? 'import.deleted.restore'
                  : `import.deleted.${key}`,
              )}
            </span>
            {key === 'keep' && preview.learned > 0 && (
              <span className="text-sm text-muted">
                {t('import.deleted.keepHint', { count: preview.learned })}
              </span>
            )}
            {key === 'discard' && (
              <span className="text-sm text-danger">
                {t('import.deleted.discardHint', { count: preview.learned })}
              </span>
            )}
            {key === 'leave' && parents}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
