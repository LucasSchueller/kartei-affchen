import { useState } from 'react';
import type { Deck } from '@kartei/core';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';
import { exampleStatus, loadExample, useExamples, type Example } from './examples';
import { releaseName } from './releaseName';

/** Example decks below "Datei importieren"; renders nothing if the server offers none. */
export function ExampleDecks({
  decks,
  onPick,
}: {
  /** Live decks, to tell which examples are here already. */
  decks: readonly Deck[];
  onPick: (file: File) => void;
}) {
  const { t } = useTranslation();
  const examples = useExamples();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  if (examples.length === 0) return null;

  function statusText(example: Example): { newer: boolean; text: string } | null {
    const status = exampleStatus(example, decks);
    if (!status) return null;
    const { relation, here } = status;
    const file = releaseName(t, example);
    const mine = here ? releaseName(t, here) : undefined;
    if (relation === 'newer')
      return {
        newer: true,
        text: t('data.examples.newer', {
          here: mine ?? t('import.update.unknown'),
          file: file ?? t('import.update.unknown'),
        }),
      };
    if (relation === 'same' && file)
      return { newer: false, text: t('data.examples.current', { release: file }) };
    return { newer: false, text: t('data.examples.compare') };
  }

  async function open(example: Example) {
    setLoading(true);
    setFailed(false);
    try {
      onPick(await loadExample(example));
    } catch (e) {
      logger.warn('example deck could not be loaded', { err: e });
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="examples">
      <h4 className="text-sm font-medium">{t('data.examples.title')}</h4>
      <p className="text-sm text-muted">{t('data.examples.hint')}</p>
      {examples.map((example) => {
        const status = statusText(example);
        return (
          <div key={example.file} className="flex flex-col gap-1">
            <button
              type="button"
              data-testid="example-open"
              className={`ka-btn self-start ${status?.newer ? 'ka-btn--primary' : 'ka-btn--secondary'}`}
              disabled={loading}
              onClick={() => void open(example)}
            >
              {t(status?.newer ? 'data.examples.update' : 'data.examples.open', {
                name: example.name,
              })}
            </button>
            {status && (
              <p className="text-sm text-muted" data-testid="example-status">
                {status.text}
              </p>
            )}
          </div>
        );
      })}
      {loading && (
        <p role="status" className="text-sm">
          {t('data.examples.loading')}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {t('data.examples.failed')}
        </p>
      )}
    </div>
  );
}
