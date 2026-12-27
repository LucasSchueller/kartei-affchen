import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Deck } from '@kartei/core';
import {
  deckDifferences,
  previewReplace,
  type DeckDifference,
  type ReplacePreview,
  type ReplaceSettings,
} from '@kartei/format';
import { logger } from '../errors/logger';
import type { ImportAnalysis } from '../import/protocol';
import { useStore } from '../store/StoreProvider';
import { deckPathOptions } from './deckOptions';

type Contents = NonNullable<ImportAnalysis['contents']>;

/** The deck the file most likely belongs to: the same deck, or one with the name of its only root. */
export function suggestDeck(contents: Contents, decks: readonly Deck[]): string {
  const ids = new Set(contents.decks.map((d) => d.id));
  const roots = contents.decks.filter((d) => d.parentId === null || !ids.has(d.parentId));
  const root = roots.length === 1 ? roots[0] : undefined;
  if (!root) return '';
  if (decks.some((d) => d.id === root.id)) return root.id;
  const sameName = decks.filter((d) => d.name === root.name);
  return sameName.length === 1 && sameName[0] ? sameName[0].id : '';
}

/** The chosen deck ('' = none yet); `ready` once the consequences are on screen. */
export interface ReplaceTarget {
  deckId: string;
  settings: ReplaceSettings;
  ready: boolean;
}

interface Preview {
  deckId: string;
  decks: readonly Deck[];
  /** null: could not be counted. */
  result: ReplacePreview | null;
  differences: DeckDifference[];
}

/**
 * Add to the collection (`onChange(null)`), or replace one deck (ADR 0025). If that deck is set up
 * differently than in the file, it also asks whose settings hold.
 */
export function ImportTarget({
  contents,
  decks,
  onChange,
}: {
  contents: Contents;
  decks: readonly Deck[];
  onChange: (target: ReplaceTarget | null) => void;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const [deckId, setDeckId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ReplaceSettings>('keep');
  const [preview, setPreview] = useState<Preview | null>(null);
  const options = useMemo(() => deckPathOptions(decks), [decks]);

  // a chosen deck that disappears meanwhile (sync, another tab) yields no preview
  const current = preview?.deckId === deckId && preview.decks === decks ? preview : null;

  useEffect(() => {
    if (!deckId) return;
    let stale = false;
    // also when the decks change under a finished preview (sync, another tab)
    onChange({ deckId, settings, ready: false });
    const load = async (): Promise<Preview> => {
      const [result, presets, user] = await Promise.all([
        previewReplace(contents, decks, deckId, store.importWriter),
        store.presets.list(),
        store.settings.getUser(),
      ]);
      const local = { decks, presets, defaultPresetId: user.defaultPresetId };
      return { deckId, decks, result, differences: deckDifferences(contents, local, deckId) };
    };
    load().then(
      (next) => {
        if (stale) return;
        setPreview(next);
        onChange({ deckId, settings, ready: next.result !== null });
      },
      (e: unknown) => {
        if (stale) return;
        logger.error('replace preview failed', { err: e });
        setPreview({ deckId, decks, result: null, differences: [] });
      },
    );
    return () => {
      stale = true;
    };
    // onChange is a new function on every render of the dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contents, decks, deckId, store]);

  function choose(next: string | null) {
    setDeckId(next);
    setSettings('keep');
    setPreview(null);
    onChange(next === null ? null : { deckId: next, settings: 'keep', ready: false });
  }

  const p = current?.result;
  return (
    <fieldset className="flex flex-col gap-3" data-testid="import-target">
      <legend className="mb-1 font-medium">{t('import.target.title')}</legend>
      {(['add', 'replace'] as const).map((key) => (
        <label key={key} className="flex items-start gap-2">
          <input
            type="radio"
            className="mt-1.5 shrink-0"
            name="import-target"
            data-testid={`import-target-${key}`}
            checked={(deckId !== null) === (key === 'replace')}
            onChange={() => choose(key === 'add' ? null : suggestDeck(contents, decks))}
          />
          <span className="flex flex-col">
            <span>{t(`import.target.${key}`)}</span>
            <span className="text-sm text-muted">{t(`import.target.${key}Hint`)}</span>
          </span>
        </label>
      ))}
      {deckId !== null && (
        <label className="flex flex-col gap-1">
          <span>{t('import.target.deck')}</span>
          <select
            data-testid="import-replace-deck"
            className="ka-input"
            value={deckId}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="" disabled>
              {t('import.target.choose')}
            </option>
            {options.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {deckId && !current && (
        <p role="status" className="text-sm text-muted">
          {t('import.target.counting')}
        </p>
      )}
      {current && !p && (
        <p role="alert" className="text-sm text-danger">
          {t('import.target.failed')}
        </p>
      )}
      {p && (
        <ul
          role="status"
          className="flex flex-col gap-1 text-sm"
          data-testid="import-replace-preview"
        >
          {p.kept > 0 && <li>{t('import.target.kept', { count: p.kept })}</li>}
          {p.moved > 0 && <li>{t('import.target.moved', { count: p.moved })}</li>}
          {p.restored > 0 && <li>{t('import.target.restored', { count: p.restored })}</li>}
          {p.created > 0 && <li>{t('import.target.created', { count: p.created })}</li>}
          <li className={p.removed > 0 ? 'font-medium text-danger' : ''}>
            {p.removed > 0
              ? t('import.target.removed', { count: p.removed })
              : t('import.target.nothingRemoved')}
          </li>
          {p.kept === 0 && p.removed > 0 && (
            <li className="font-medium text-danger">{t('import.target.noMatch')}</li>
          )}
        </ul>
      )}
      {deckId && p && current.differences.length > 0 && (
        <fieldset className="flex flex-col gap-2" data-testid="import-replace-settings">
          <legend className="mb-1 font-medium">{t('import.target.settings')}</legend>
          <p className="text-sm text-muted">
            {t('import.target.settingsDiffer', {
              list: current.differences.map((d) => t(`import.target.difference.${d}`)).join(', '),
            })}
          </p>
          {(['keep', 'file'] as const).map((key) => (
            <label key={key} className="flex items-start gap-2">
              <input
                type="radio"
                className="mt-1.5 shrink-0"
                name="import-replace-settings"
                data-testid={`import-settings-${key}`}
                checked={settings === key}
                onChange={() => {
                  setSettings(key);
                  onChange({ deckId, settings: key, ready: true });
                }}
              />
              <span>
                {t(key === 'keep' ? 'import.target.settingsKeep' : 'import.target.settingsFile')}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </fieldset>
  );
}
