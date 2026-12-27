import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';
import { loadExample, useExamples, type Example } from './examples';

/** Example decks below "Datei importieren"; renders nothing if the server offers none. */
export function ExampleDecks({ onPick }: { onPick: (file: File) => void }) {
  const { t } = useTranslation();
  const examples = useExamples();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  if (examples.length === 0) return null;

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
      {examples.map((example) => (
        <button
          key={example.file}
          type="button"
          data-testid="example-open"
          className="ka-btn ka-btn--secondary self-start"
          disabled={loading}
          onClick={() => void open(example)}
        >
          {t('data.examples.open', { name: example.name })}
        </button>
      ))}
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
